import { SellerBadge } from "@/components/SellerBadge";
import { isMemberSellerListing } from "@/lib/sellerIdentity";
import { StorageImage } from '@/components/StorageMedia';
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Flame, Gem, Package, Store, Tag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { HomeNote, HOME_CARD_WIDTH, HOME_POST_WIDTH, HOME_RAIL, HOME_ROW, HOME_ROW_POST, RailEnd } from "@/components/HomeSection";
import { PromoCountdown, useExpiryTick } from "@/components/PromoCountdown";
import { getVaultDiscovery } from "@/lib/vaultPublic.functions";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { boostAnnouncementText, dropActiveDuplicates, groupBySeller, mixTrending, promotedOrder, recentlyAdded, sellingMethods } from "@/lib/homeRows";
import { listingKeys, pickUnique } from "@/lib/homeDedupe";
import { AnnouncementThumb, CompactAnnouncement, announcementActionClass } from "@/components/CompactAnnouncement";
import { AVAILABILITY_COLUMNS, listingBuyable, type AvailabilityListing } from "@/lib/listingAvailability";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { useShuffleBucket } from "@/lib/shuffle";
import { tx } from "@/lib/phase2Text";
import { presentationCover, withPresentationCovers } from "@/lib/listingPresentation";
import { PresentationCoverLabel } from "@/components/PresentationCover";

export type HomeListingRow = AvailabilityListing & {
  id: string; title: string; category?: string | null; department?: string | null; image_url: string | null; seller_id: string | null; channel: string | null; created_at: string;
  price: number | null; buy_now_price: number | null; current_bid: number | null; starting_bid: number | null;
  is_auction: boolean | null; listing_type: string | null; accepts_offers: boolean | null; is_demo: boolean | null;
  back_image_url?: string | null; product_details?: unknown; presentation_image_url?: string | null;
};
type Row = HomeListingRow;
const COLUMNS = `${AVAILABILITY_COLUMNS},title,image_url,back_image_url,product_details,vault_card_id,seller_id,channel,created_at,price,buy_now_price,current_bid,starting_bid,is_auction,listing_type,accepts_offers,is_demo,category,department`;
/** Only what any visitor may see and buy right now: public, not a demo, not sold, closed or expired. */
const shoppable = (rows: Row[], channel: string) => rows.filter((l) => l.channel === channel && l.is_demo !== true && isPublicListingVisible(l as never) && listingBuyable(l));

function Picture({ src, alt, presentation = false }: { src: string | null; alt: string; presentation?: boolean }) {
  return (
    <div className="relative aspect-square overflow-hidden bg-muted">
      {src ? <StorageImage src={src} alt={presentation ? `${alt} — AI presentation` : alt} loading="lazy" decoding="async" className="h-full w-full object-contain p-1" />
        : <div className="flex h-full items-center justify-center"><Package className="h-7 w-7 text-primary/70" aria-hidden="true" /></div>}
      {presentation && <PresentationCoverLabel />}
    </div>
  );
}

export function ListingCard({ l, promoted = false, methods = false, inert = false }: { l: Row & { boost_ends_at?: string }; promoted?: boolean; methods?: boolean; /** Sample cards open nothing. */ inert?: boolean }) {
  const display = getListingPriceDisplay(l as never, true);
  const cover = presentationCover(l);
  const cls = "home-card group relative flex h-full min-w-0 flex-col overflow-hidden";
  const body = (
    <>
      <Picture src={cover?.url ?? l.image_url} alt={l.title} presentation={!!cover} />
      {promoted && <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-bold text-highlight ring-1 ring-highlight/50">{tx("Promoted")}</span>}
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{l.title}</p>
        {display.kind === "offer" ? <p className="text-sm font-bold text-primary">{tx("Make Offer")}</p>
          : <p className="text-sm font-black text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>}
        {promoted && <PromoCountdown endsAt={l.boost_ends_at} />}
        {methods && <p className="mt-auto flex flex-wrap gap-1">{sellingMethods(l).map((m) => <span key={m} className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">{m}</span>)}</p>}
      </div>
    </>
  );
  if (inert) return <div className={cls} data-promoted={promoted ? "true" : undefined}>{body}</div>;
  // The seller line sits outside the listing link, so its @username and store name are links of their own.
  const sellerId = (l as { seller_id?: string | null }).seller_id;
  return (
    <div className={cls} data-promoted={promoted ? "true" : undefined}>
      <Link to="/market/$id" params={{ id: l.id }} className="relative flex min-w-0 flex-1 flex-col">{body}</Link>
      {sellerId && isMemberSellerListing(l as { channel?: string | null }) && <div className="min-w-0 px-3 pb-3"><SellerBadge sellerId={sellerId} size="xs" className="flex-wrap gap-y-1" /></div>}
    </div>
  );
}

export type TrendingSeller = { username: string | null; avatar: string | null };
type PromotedRow = Row & { boost_ends_at?: string };
export type TrendingMarketData = { organic: Row[]; paid: PromotedRow[]; free: PromotedRow[]; sellers?: Record<string, TrendingSeller> };

/**
 * What Trending Marketplace is built from, for Home and the View All page alike: running paid promotions,
 * running free promotions and the listings the server ranked by genuine engagement. Every listing is
 * rechecked, so sold, closed, expired and hidden listings drop out whatever promotion time is left.
 */
export function useTrendingMarket(enabled = true) {
  return useQuery({
    queryKey: ["trending-market"], staleTime: 30_000, refetchInterval: 60_000, enabled,
    queryFn: async (): Promise<TrendingMarketData> => {
      // Promotions only (owner rule Dec 9 2026): an unpromoted listing never appears in Trending.
      const boosts = await supabase.rpc("public_listing_boosts", {});
      if (boosts.error) throw new Error("Trending is unavailable.");
      const organicIds: string[] = [];
      const now = Date.now();
      const running = (Array.isArray(boosts.data) ? (boosts.data as Array<{ id?: unknown; boost_ends_at?: unknown; boost_kind?: unknown }>) : [])
        .filter((b) => typeof b.id === "string" && typeof b.boost_ends_at === "string" && Date.parse(b.boost_ends_at) > now);
      const ends = new Map(running.map((b) => [String(b.id), String(b.boost_ends_at)]));
      const paidIds = running.filter((b) => b.boost_kind === "paid").map((b) => String(b.id));
      const freeIds = running.filter((b) => b.boost_kind === "free").map((b) => String(b.id));
      // Promotions are read first so a long organic list can never push one out of the read.
      const ids = [...new Set([...paidIds, ...freeIds, ...organicIds])].slice(0, 200);
      if (!ids.length) return { organic: [], paid: [], free: [] };
      const { data, error } = await supabase.from("listings").select(COLUMNS as "*").in("id", ids);
      if (error) throw new Error("Trending is unavailable.");
      const rows = await withPresentationCovers(shoppable((data ?? []) as unknown as Row[], "marketplace"));
      const byId = new Map(rows.map((l) => [l.id, l]));
      const pick = (list: string[]): PromotedRow[] => list.flatMap((id) => { const l = byId.get(id), end = ends.get(id); return l ? [end ? { ...l, boost_ends_at: end } : l] : []; });
      const paid = pick(paidIds), free = pick(freeIds);
      // The promoting sellers' own names and pictures, from the public profile projection only.
      const sellerIds = [...new Set([...paid, ...free].flatMap((l) => (l.seller_id ? [l.seller_id] : [])))];
      const profiles = sellerIds.length ? await supabase.rpc("public_profiles_by_ids", { _ids: sellerIds }) : { data: [] };
      const sellers: Record<string, TrendingSeller> = {};
      for (const p of (profiles.data ?? []) as Array<{ id: string; username: string | null; avatar_url: string | null }>) sellers[p.id] = { username: p.username, avatar: p.avatar_url };
      return { organic: pick(organicIds).map(({ boost_ends_at: _end, ...l }) => l as Row), paid, free, sellers };
    },
  });
}

/** The Trending order for one screen. A promotion that has run out since the last read loses its place at once. */
export function trendingMarketOrder(data: TrendingMarketData | undefined, opts: { limit: number; seed: number; allowed?: (l: Row) => boolean; now?: number }) {
  const now = opts.now ?? Date.now(), allowed = opts.allowed ?? (() => true);
  const asRow = (l: PromotedRow) => ({ ...l, sellerId: l.seller_id, ...(l.boost_ends_at ? { endsAt: l.boost_ends_at } : {}), productKey: `${l.seller_id ?? ""}|${l.title.trim().toLowerCase().replace(/\s+/g, " ")}|${l.image_url ?? ""}` });
  const stillRunning = (l: PromotedRow) => !l.boost_ends_at || Date.parse(l.boost_ends_at) > now;
  const list = (rows: Row[] | undefined, promoted: boolean) => (rows ?? []).filter((l) => allowed(l) && (!promoted || stillRunning(l))).map(asRow);
  return mixTrending(list(data?.organic, false), list(data?.paid, true), list(data?.free, true), { limit: opts.limit, seed: opts.seed });
}

/**
 * Trending Marketplace on Home: paid promotions first, free promotions next, then Marketplace listings
 * members are genuinely bidding on, making offers on, saving and buying. Promotions are labelled.
 */
export function HomeTrendingMarket({ onShown, sample }: { onShown?: (ids: string[]) => void; /** Development-only sample content for layout review. */ sample?: TrendingMarketData | undefined }) {
  const { preferences } = useDiscoveryPreferences();
  const bucket = useShuffleBucket();
  const q = useTrendingMarket(!sample);
  // Bumps the moment the soonest promotion runs out, so it leaves the row (and its group) without a refresh.
  const tick = useExpiryTick(sample ? [] : [...(q.data?.paid ?? []), ...(q.data?.free ?? [])].map((l) => l.boost_ends_at));
  const row = useMemo(() => trendingMarketOrder(sample ?? q.data, { limit: 10, seed: bucket, now: tick, allowed: (l) => discoveryAllowed(preferences, l.title, [l.category, l.department]) }), [q.data, sample, bucket, preferences, tick]);
  // Promotions: one compact announcement per seller, paid before free and the soonest to end first, so no seller
  // takes more than one place however many items they promote. Every listing was rechecked as buyable in the read.
  const groups = useMemo(() => {
    if (sample) return [];
    const now = Math.max(tick, Date.now()), ok = (l: PromotedRow) => discoveryAllowed(preferences, l.title, [l.category, l.department]) && (!l.boost_ends_at || Date.parse(l.boost_ends_at) > now);
    return groupBySeller<PromotedRow>(promotedOrder<PromotedRow>((q.data?.paid ?? []).filter(ok), (q.data?.free ?? []).filter(ok)));
  }, [q.data, sample, preferences, bucket, tick]);
  const shownIds = [...new Set([...groups.flatMap((g) => g.items.map((l) => l.id)), ...row.map((r) => r.item.id)])].join(",");
  useEffect(() => { if (q.isSuccess) onShown?.(shownIds ? shownIds.split(",") : []); }, [q.isSuccess, shownIds, onShown]);
  if (sample) return <div className={HOME_ROW} data-testid="home-trending">{row.map((r) => <ListingCard key={r.item.id} l={r.item} promoted={r.promoted} inert />)}</div>;
  if (q.isPending) return <HomeNote icon={Flame} role="status">{tx("Loading trending products…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("Trending products couldn’t load.")}</HomeNote>;
  if (!row.length && !groups.length) return <HomeNote icon={Flame}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.trending))}</HomeNote>;
  // Up to ten entries in all: a seller's grouped promotions count as one entry, then genuine activity fills the rest.
  const shownGroups = groups.slice(0, 10);
  const organic = row.filter((r) => !r.promoted).slice(0, Math.max(0, 10 - shownGroups.length));
  return (
    <div className={`${HOME_RAIL} items-stretch`} data-testid="home-trending">
      {shownGroups.map((g) => {
            const seller = q.data?.sellers?.[g.sellerId], name = seller?.username ? `@${seller.username}` : tx("A seller"), first = g.items[0]!;
            return (
              <div key={g.sellerId} className={HOME_POST_WIDTH} data-testid="home-trending-promoted"><CompactAnnouncement testId="boost-announcement"
                avatar={<span className="block h-9 w-9 overflow-hidden rounded-full bg-muted ring-1 ring-primary/40">{seller?.avatar ? <StorageImage src={seller.avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs font-bold">{(seller?.username ?? "?")[0]?.toUpperCase()}</span>}</span>}
                name={seller?.username ? <Link to="/@{$username}" params={{ username: seller.username }} className="text-primary">{name}</Link> : name}
                badge={<span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold ring-1 ring-gold/25">{tx("Promoted")}</span>}
                text={g.items.length === 1 ? `${boostAnnouncementText(name, 1)} ${first.title}` : boostAnnouncementText(name, g.items.length)}
                note={g.items.length > 1 ? <PromoCountdown endsAt={first.boost_ends_at} prefix={tx("Next ends in")} /> : <PromoCountdown endsAt={first.boost_ends_at} />}
                thumbs={g.items.slice(0, 3).map((l) => <Link key={l.id} to="/market/$id" params={{ id: l.id }} aria-label={l.title} title={l.title} className="flex flex-col items-center gap-0.5"><AnnouncementThumb src={l.image_url} alt={l.title} />{g.items.length > 1 && <PromoCountdown endsAt={l.boost_ends_at} className="text-[9px]" short />}</Link>)}
                extra={Math.max(0, g.items.length - 3)}
                action={g.items.length === 1 || !seller?.username
                  ? <Link to="/market/$id" params={{ id: first.id }} className={announcementActionClass}>{tx("View Item")}</Link>
                  : <Link to="/seller/$username" params={{ username: seller.username }} className={announcementActionClass}>{tx("View Items")}</Link>}
              /></div>
            );
      })}
      {organic.map((r) => <div key={r.item.id} className={HOME_CARD_WIDTH}><ListingCard l={r.item} /></div>)}
      <RailEnd className="w-40" />
    </div>
  );
}

/** Marketplace — Recently Added: active Marketplace listings, newest first by the day they were first published. */
export function HomeMarketNew({ sample, taken, onShown }: { sample?: Row[] | undefined; /** What sections placed before this one already show. */ taken?: ReadonlySet<string>; onShown?: (keys: string[]) => void } = {}) {
  const { preferences } = useDiscoveryPreferences();
  const q = useQuery({
    queryKey: ["home-market-new", !!preferences.search], staleTime: 30_000, refetchInterval: 60_000, enabled: !sample,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select(COLUMNS as "*")
        .eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null)
        .gt("expires_at", new Date().toISOString()).not("auction_status", "in", "(draft,private,cancelled)")
        .order("created_at", { ascending: false }).limit(preferences.search ? 300 : 40);
      if (error) throw new Error("Listings are unavailable.");
      // Identical listings from one seller show once, at the earliest date. Cancelled history is not readable here yet
      // (see docs/development/recently-added-repost-investigation.md), so a cancel-and-repost needs the database step.
      const rows = await withPresentationCovers(shoppable((data ?? []) as unknown as Row[], "marketplace"));
      const keep = new Set(dropActiveDuplicates(rows.map((l) => ({ id: l.id, sellerId: l.seller_id, title: l.title, imageUrl: l.image_url, created_at: l.created_at }))).map((r) => r.id));
      return recentlyAdded(rows.filter((l) => keep.has(l.id)), preferences.search ? 300 : 40);
    },
  });
  const eligible = (sample ?? q.data ?? []).filter(l => discoveryAllowed(preferences, l.title, [l.category, l.department]));
  const shown = sample ? eligible.slice(0, 10) : pickUnique(eligible, listingKeys, taken ?? new Set(), 10);
  const shownKeys = shown.flatMap(listingKeys).join("\n");
  useEffect(() => { if (q.isSuccess) onShown?.(shownKeys ? shownKeys.split("\n") : []); }, [q.isSuccess, shownKeys, onShown]);
  if (sample) return <div className={HOME_ROW} data-testid="home-market-new">{recentlyAdded(shown, 10).map((l) => <ListingCard key={l.id} l={l} methods inert />)}</div>;
  if (q.isPending) return <HomeNote icon={Tag} role="status">{tx("Loading new listings…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("New listings couldn’t load.")}</HomeNote>;
  if (!shown.length) return <HomeNote icon={Tag}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.market))}</HomeNote>;
  return <div className={HOME_ROW} data-testid="home-market-new">{shown.map((l) => <ListingCard key={l.id} l={l} methods />)}<RailEnd /></div>;
}

/** PB Store: the official trading-card retail division. Fixed prices only, so a card shows a price and nothing else. */
export function HomePbHub({ sample, taken, onShown }: { sample?: Row[] | undefined; taken?: ReadonlySet<string>; onShown?: (keys: string[]) => void } = {}) {
  const { preferences } = useDiscoveryPreferences();
  const q = useQuery({
    queryKey: ["home-pb-hub", !!preferences.search], staleTime: 30_000, refetchInterval: 60_000, enabled: !sample,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select(COLUMNS as "*")
        .eq("channel", "pb_store").eq("visibility", "public").eq("is_demo", false).is("closed_at", null)
        .gt("expires_at", new Date().toISOString()).eq("auction_status", "active")
        .order("created_at", { ascending: false }).limit(preferences.search ? 200 : 30);
      if (error) throw new Error("PB Store is unavailable.");
      const rows = await withPresentationCovers(shoppable((data ?? []) as unknown as Row[], "pb_store"));
      return rows.filter((p) => Number(p.buy_now_price ?? p.price ?? 0) > 0);
    },
  });
  const eligibleHub = (sample ?? q.data)?.filter(l => discoveryAllowed(preferences, l.title, [l.category, l.department]));
  const items = eligibleHub && (sample ? eligibleHub.slice(0, 10) : pickUnique(eligibleHub, listingKeys, taken ?? new Set(), 10));
  const hubKeys = (items ?? []).flatMap(listingKeys).join("\n");
  useEffect(() => { if (q.isSuccess) onShown?.(hubKeys ? hubKeys.split("\n") : []); }, [q.isSuccess, hubKeys, onShown]);
  if (!items && q.isError) return <HomeNote role="alert" tone="error">{tx("PB Store products couldn’t load.")}</HomeNote>;
  if (!items) return <HomeNote icon={Store} role="status">{tx("Loading PB Store products…")}</HomeNote>;
  if (!items.length) return <HomeNote icon={Store}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.hub))}</HomeNote>;
  const cls = "home-card group flex h-full min-w-0 flex-col overflow-hidden";
  return (
    <div className={HOME_ROW} data-testid="home-pb-hub">
      {items.map((p) => {
        const cover = presentationCover(p);
        const body = (
          <>
            <Picture src={cover?.url ?? p.image_url} alt={p.title} presentation={!!cover} />
            <div className="flex flex-1 flex-col gap-1 p-3">
              <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{p.title}</p>
              <p className="text-sm font-black text-primary">${Number(p.buy_now_price ?? p.price ?? 0).toFixed(2)}</p>
              <p className="mt-auto text-[11px] text-muted-foreground">{tx("In stock · Buy Now")}</p>
            </div>
          </>
        );
        return sample ? <div key={p.id} className={cls}>{body}</div> : <Link key={p.id} to="/market/$id" params={{ id: p.id }} className={cls}>{body}</Link>;
      })}
      <RailEnd />
    </div>
  );
}

/**
 * Public Vault: members who chose to share their collection, with a few of their public items. Only
 * public items are ever read here; values, costs and private collections are never part of it.
 */
export type VaultSample = { ownerId: string; ownerName: string | null; items: number; cover: string | null; avatar: string | null; pictures: string[]; offers: boolean; trades: boolean };
export function HomePublicVault({ sample, taken }: { sample?: VaultSample[] | undefined; /** Vaults that Community already announces above. */ taken?: ReadonlySet<string> } = {}) {
  const { preferences, userId } = useDiscoveryPreferences();
  const load = useServerFn(getVaultDiscovery);
  const q = useQuery({
    queryKey: ["home-public-vault", userId ?? "guest", preferences.exclusions, preferences.search ?? ""], staleTime: 30_000, refetchInterval: 60_000, enabled: !sample,
    queryFn: async () => {
      const r = await load();
      if (!r.ok) throw new Error("Public Vaults are unavailable.");
      const owners = r.discovery.collections.slice(0, preferences.search ? 200 : 10);
      const ids = owners.map((o) => o.ownerId);
      const profiles = ids.length ? await supabase.rpc("public_profiles_by_ids", { _ids: ids }) : { data: [] };
      const avatar = new Map(((profiles.data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((p) => [p.id, p.avatar_url]));
      const all = [...r.discovery.recent, ...r.discovery.acceptingOffers];
      return owners.flatMap((o) => {
        const mine = all.filter((i) => i.ownerId === o.ownerId && discoveryAllowed(preferences, i.name, [i.category]));
        if (!o.ownerName || (preferences.exclusions.length > 0 && !preferences.search && !mine.length)) return [];
        // A search keeps a Vault whose owner or public items fit the words, and shows only those items.
        if (preferences.search && !mine.length && !searchMatches(preferences.search, [o.ownerName])) return [];
        const pictures = [...new Set(mine.map((i) => i.imageUrl).filter((u): u is string => !!u))].slice(0, 3);
        return [{ ...o, avatar: avatar.get(o.ownerId) ?? null, pictures: pictures.length ? pictures : !preferences.exclusions.length && o.cover ? [o.cover] : [],
          offers: mine.some((i) => i.acceptsOffers), trades: mine.some((i) => i.acceptsTrades) }];
      });
    },
  });
  const owners = sample ?? q.data;
  if (!owners && q.isError) return <HomeNote role="alert" tone="error">{tx("Public Vaults couldn’t load.")}</HomeNote>;
  if (!owners) return <HomeNote icon={Gem} role="status">{tx("Loading public Vaults…")}</HomeNote>;
  if (!owners.length) return <HomeNote icon={Gem}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.vault))}</HomeNote>;
  // A Vault already announced in Community is skipped here while enough other Vaults exist.
  const shownOwners = pickUnique(owners, (c) => [`vault:${(c.ownerName ?? "").toLowerCase()}`], taken ?? new Set<string>(), 10, 3);
  return (
    <div className={HOME_ROW_POST} data-testid="home-public-vault">
      {shownOwners.map((c) => {
        const open = sample ? { to: "/vault/discover" as const } : { to: "/vault/discover" as const, search: { owner: c.ownerName ?? "" } };
        return (
          <CompactAnnouncement key={c.ownerId} testId="vault-discovery-entry"
            avatar={<span className="block h-9 w-9 overflow-hidden rounded-full bg-muted ring-1 ring-highlight/40">{c.avatar ? <StorageImage src={c.avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs font-bold">{c.ownerName?.[0]?.toUpperCase()}</span>}</span>}
            name={sample ? `@${c.ownerName}` : <Link to="/@{$username}" params={{ username: c.ownerName ?? "" }} className="text-primary">@{c.ownerName}</Link>}
            badge={(c.offers || c.trades) ? <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{c.offers ? tx("Open to offers") : tx("Open to trades")}</span> : undefined}
            text={`@${c.ownerName} opened their Vault to the public. Come check out their collection of ${c.items} ${c.items === 1 ? "item" : "items"}!`}
            thumbs={c.pictures.slice(0, 3).map((src) => <Link key={src} {...open} aria-label="Explore Vault"><AnnouncementThumb src={src} alt="" /></Link>)}
            extra={Math.max(0, c.items - Math.min(3, c.pictures.length))}
            action={<Link {...open} className={announcementActionClass}>{tx("Explore Vault")}</Link>}
          />
        );
      })}
      <RailEnd className="w-40!" />
    </div>
  );
}
