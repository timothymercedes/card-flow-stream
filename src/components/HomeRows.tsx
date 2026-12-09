import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Flame, Gem, Package, Store, Tag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { HomeNote, HOME_ROW } from "@/components/HomeSection";
import { getTrendingProducts } from "@/lib/discovery.functions";
import { getVaultDiscovery } from "@/lib/vaultPublic.functions";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { dropActiveDuplicates, mixTrending, recentlyAdded, sellingMethods } from "@/lib/homeRows";
import { AVAILABILITY_COLUMNS, listingBuyable, type AvailabilityListing } from "@/lib/listingAvailability";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { useShuffleBucket } from "@/lib/shuffle";
import { tx } from "@/lib/phase2Text";

export type HomeListingRow = AvailabilityListing & {
  id: string; title: string; category?: string | null; department?: string | null; image_url: string | null; seller_id: string | null; channel: string | null; created_at: string;
  price: number | null; buy_now_price: number | null; current_bid: number | null; starting_bid: number | null;
  is_auction: boolean | null; listing_type: string | null; accepts_offers: boolean | null; is_demo: boolean | null;
};
type Row = HomeListingRow;
const COLUMNS = `${AVAILABILITY_COLUMNS},title,image_url,seller_id,channel,created_at,price,buy_now_price,current_bid,starting_bid,is_auction,listing_type,accepts_offers,is_demo,category,department`;
/** Only what any visitor may see and buy right now: public, not a demo, not sold, closed or expired. */
const shoppable = (rows: Row[], channel: string) => rows.filter((l) => l.channel === channel && l.is_demo !== true && isPublicListingVisible(l as never) && listingBuyable(l));

function Picture({ src, alt }: { src: string | null; alt: string }) {
  return (
    <div className="aspect-square overflow-hidden bg-muted">
      {src ? <img src={src} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-contain p-1" />
        : <div className="flex h-full items-center justify-center"><Package className="h-7 w-7 text-primary/70" aria-hidden="true" /></div>}
    </div>
  );
}

function ListingCard({ l, promoted = false, methods = false, inert = false }: { l: Row; promoted?: boolean; methods?: boolean; /** Sample cards open nothing. */ inert?: boolean }) {
  const display = getListingPriceDisplay(l as never, true);
  const cls = "home-card group relative flex h-full min-w-0 flex-col overflow-hidden";
  const body = (
    <>
      <Picture src={l.image_url} alt={l.title} />
      {promoted && <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-bold text-highlight ring-1 ring-highlight/50">{tx("Promoted")}</span>}
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{l.title}</p>
        {display.kind === "offer" ? <p className="text-sm font-bold text-primary">{tx("Make Offer")}</p>
          : <p className="text-sm font-black text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>}
        {methods && <p className="mt-auto flex flex-wrap gap-1">{sellingMethods(l).map((m) => <span key={m} className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">{m}</span>)}</p>}
      </div>
    </>
  );
  return inert ? <div className={cls} data-promoted={promoted ? "true" : undefined}>{body}</div>
    : <Link to="/market/$id" params={{ id: l.id }} className={cls} data-promoted={promoted ? "true" : undefined}>{body}</Link>;
}

export type TrendingMarketData = { organic: Row[]; paid: Row[]; free: Row[] };
type PromotedRow = Row & { boost_ends_at?: string };

/**
 * What Trending Marketplace is built from, for Home and the View All page alike: running paid promotions,
 * running free promotions and the listings the server ranked by genuine engagement. Every listing is
 * rechecked, so sold, closed, expired and hidden listings drop out whatever promotion time is left.
 */
export function useTrendingMarket(enabled = true) {
  const loadTrending = useServerFn(getTrendingProducts);
  return useQuery({
    queryKey: ["trending-market"], staleTime: 60_000, refetchInterval: 120_000, enabled,
    queryFn: async (): Promise<TrendingMarketData> => {
      const [trending, boosts] = await Promise.all([loadTrending(), supabase.rpc("public_listing_boosts", {})]);
      if (!trending.ok || boosts.error) throw new Error("Trending is unavailable.");
      const organicIds = trending.items.filter((p) => p.href.to === "/market/$id" && p.source !== "pb_store").map((p) => p.id);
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
      const byId = new Map(shoppable((data ?? []) as unknown as Row[], "marketplace").map((l) => [l.id, l]));
      const pick = (list: string[]): PromotedRow[] => list.flatMap((id) => { const l = byId.get(id), end = ends.get(id); return l ? [end ? { ...l, boost_ends_at: end } : l] : []; });
      return { organic: pick(organicIds).map(({ boost_ends_at: _end, ...l }) => l as Row), paid: pick(paidIds), free: pick(freeIds) };
    },
  });
}

/** The Trending order for one screen. A promotion that has run out since the last read loses its place at once. */
export function trendingMarketOrder(data: TrendingMarketData | undefined, opts: { limit: number; seed: number; allowed?: (l: Row) => boolean; now?: number }) {
  const now = opts.now ?? Date.now(), allowed = opts.allowed ?? (() => true);
  const asRow = (l: Row) => ({ ...l, sellerId: l.seller_id, productKey: `${l.seller_id ?? ""}|${l.title.trim().toLowerCase().replace(/\s+/g, " ")}|${l.image_url ?? ""}` });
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
  const row = useMemo(() => trendingMarketOrder(sample ?? q.data, { limit: 10, seed: bucket, allowed: (l) => discoveryAllowed(preferences, l.title, [l.category, l.department]) }), [q.data, sample, bucket, preferences]);
  const shownIds = row.map((r) => r.item.id).join(",");
  useEffect(() => { if (q.isSuccess) onShown?.(shownIds ? shownIds.split(",") : []); }, [q.isSuccess, shownIds, onShown]);
  if (sample) return <div className={HOME_ROW} data-testid="home-trending">{row.map((r) => <ListingCard key={r.item.id} l={r.item} promoted={r.promoted} inert />)}</div>;
  if (q.isPending) return <HomeNote icon={Flame} role="status">{tx("Loading trending products…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("Trending products couldn’t load.")}</HomeNote>;
  if (!row.length) return <HomeNote icon={Flame}>{tx(HOME_EMPTY_TEXT.trending)}</HomeNote>;
  return <div className={HOME_ROW} data-testid="home-trending">{row.map((r) => <ListingCard key={r.item.id} l={r.item} promoted={r.promoted} />)}</div>;
}

/** Marketplace — Recently Added: active Marketplace listings, newest first by the day they were first published. */
export function HomeMarketNew({ sample }: { sample?: Row[] | undefined } = {}) {
  const { preferences } = useDiscoveryPreferences();
  const q = useQuery({
    queryKey: ["home-market-new"], staleTime: 60_000, enabled: !sample,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select(COLUMNS as "*")
        .eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null)
        .gt("expires_at", new Date().toISOString()).not("auction_status", "in", "(draft,private,cancelled)")
        .order("created_at", { ascending: false }).limit(40);
      if (error) throw new Error("Listings are unavailable.");
      // Identical listings from one seller show once, at the earliest date. Cancelled history is not readable here yet
      // (see docs/development/recently-added-repost-investigation.md), so a cancel-and-repost needs the database step.
      const rows = shoppable((data ?? []) as unknown as Row[], "marketplace");
      const keep = new Set(dropActiveDuplicates(rows.map((l) => ({ id: l.id, sellerId: l.seller_id, title: l.title, imageUrl: l.image_url, created_at: l.created_at }))).map((r) => r.id));
      return recentlyAdded(rows.filter((l) => keep.has(l.id)), 40);
    },
  });
  const shown = (sample ?? q.data ?? []).filter(l => discoveryAllowed(preferences, l.title, [l.category, l.department])).slice(0, 10);
  if (sample) return <div className={HOME_ROW} data-testid="home-market-new">{recentlyAdded(shown, 10).map((l) => <ListingCard key={l.id} l={l} methods inert />)}</div>;
  if (q.isPending) return <HomeNote icon={Tag} role="status">{tx("Loading new listings…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("New listings couldn’t load.")}</HomeNote>;
  if (!shown.length) return <HomeNote icon={Tag}>{tx(HOME_EMPTY_TEXT.market)}</HomeNote>;
  return <div className={HOME_ROW} data-testid="home-market-new">{shown.map((l) => <ListingCard key={l.id} l={l} methods />)}</div>;
}

/** PB Hub: the official trading-card retail division. Fixed prices only, so a card shows a price and nothing else. */
export function HomePbHub({ sample }: { sample?: Row[] | undefined } = {}) {
  const { preferences } = useDiscoveryPreferences();
  const q = useQuery({
    queryKey: ["home-pb-hub"], staleTime: 60_000, enabled: !sample,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select(COLUMNS as "*")
        .eq("channel", "pb_store").eq("visibility", "public").eq("is_demo", false).is("closed_at", null)
        .gt("expires_at", new Date().toISOString()).eq("auction_status", "active")
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw new Error("PB Hub is unavailable.");
      return shoppable((data ?? []) as unknown as Row[], "pb_store").filter((p) => Number(p.buy_now_price ?? p.price ?? 0) > 0);
    },
  });
  const items = (sample ?? q.data)?.filter(l => discoveryAllowed(preferences, l.title, [l.category, l.department])).slice(0, 10);
  if (!items && q.isError) return <HomeNote role="alert" tone="error">{tx("PB Hub products couldn’t load.")}</HomeNote>;
  if (!items) return <HomeNote icon={Store} role="status">{tx("Loading PB Hub products…")}</HomeNote>;
  if (!items.length) return <HomeNote icon={Store}>{tx(HOME_EMPTY_TEXT.hub)}</HomeNote>;
  const cls = "home-card group flex h-full min-w-0 flex-col overflow-hidden";
  return (
    <div className={HOME_ROW} data-testid="home-pb-hub">
      {items.map((p) => {
        const body = (
          <>
            <Picture src={p.image_url} alt={p.title} />
            <div className="flex flex-1 flex-col gap-1 p-3">
              <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{p.title}</p>
              <p className="text-sm font-black text-primary">${Number(p.buy_now_price ?? p.price ?? 0).toFixed(2)}</p>
              <p className="mt-auto text-[11px] text-muted-foreground">{tx("In stock · Buy Now")}</p>
            </div>
          </>
        );
        return sample ? <div key={p.id} className={cls}>{body}</div> : <Link key={p.id} to="/market/$id" params={{ id: p.id }} className={cls}>{body}</Link>;
      })}
    </div>
  );
}

/**
 * Public Vault: members who chose to share their collection, with a few of their public items. Only
 * public items are ever read here; values, costs and private collections are never part of it.
 */
export type VaultSample = { ownerId: string; ownerName: string | null; items: number; cover: string | null; avatar: string | null; pictures: string[]; offers: boolean; trades: boolean };
export function HomePublicVault({ sample }: { sample?: VaultSample[] | undefined } = {}) {
  const { preferences, userId } = useDiscoveryPreferences();
  const load = useServerFn(getVaultDiscovery);
  const q = useQuery({
    queryKey: ["home-public-vault", userId ?? "guest", preferences.exclusions], staleTime: 60_000, enabled: !sample,
    queryFn: async () => {
      const r = await load();
      if (!r.ok) throw new Error("Public Vaults are unavailable.");
      const owners = r.discovery.collections.slice(0, 10);
      const ids = owners.map((o) => o.ownerId);
      const profiles = ids.length ? await supabase.rpc("public_profiles_by_ids", { _ids: ids }) : { data: [] };
      const avatar = new Map(((profiles.data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((p) => [p.id, p.avatar_url]));
      const all = [...r.discovery.recent, ...r.discovery.acceptingOffers];
      return owners.flatMap((o) => {
        const mine = all.filter((i) => i.ownerId === o.ownerId && discoveryAllowed(preferences, i.name, [i.category]));
        if (!o.ownerName || (preferences.exclusions.length > 0 && !mine.length)) return [];
        const pictures = [...new Set(mine.map((i) => i.imageUrl).filter((u): u is string => !!u))].slice(0, 3);
        return [{ ...o, avatar: avatar.get(o.ownerId) ?? null, pictures: pictures.length ? pictures : !preferences.exclusions.length && o.cover ? [o.cover] : [],
          offers: mine.some((i) => i.acceptsOffers), trades: mine.some((i) => i.acceptsTrades) }];
      });
    },
  });
  const owners = sample ?? q.data;
  if (!owners && q.isError) return <HomeNote role="alert" tone="error">{tx("Public Vaults couldn’t load.")}</HomeNote>;
  if (!owners) return <HomeNote icon={Gem} role="status">{tx("Loading public Vaults…")}</HomeNote>;
  if (!owners.length) return <HomeNote icon={Gem}>{tx(HOME_EMPTY_TEXT.vault)}</HomeNote>;
  return (
    <div className={HOME_ROW} data-testid="home-public-vault">
      {owners.map((c) => (
        <Link key={c.ownerId} to={sample ? "/vault/discover" : "/@{$username}"} params={sample ? {} : { username: c.ownerName ?? "" }} className="home-card group flex h-full min-w-0 flex-col overflow-hidden">
          <div className="grid aspect-square grid-cols-2 gap-0.5 overflow-hidden bg-muted">
            {c.pictures.map((src, i) => <img key={src} src={src} alt="" loading="lazy" decoding="async" className={`h-full w-full object-cover ${c.pictures.length === 1 || (c.pictures.length === 3 && i === 0) ? "col-span-2" : ""}`} />)}
            {!c.pictures.length && <div className="col-span-2 flex items-center justify-center"><Gem className="h-7 w-7 text-primary/70" aria-hidden="true" /></div>}
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="block h-7 w-7 shrink-0 overflow-hidden rounded-full bg-muted ring-1 ring-highlight/40">
                {c.avatar ? <img src={c.avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs font-bold">{c.ownerName?.[0]?.toUpperCase()}</span>}
              </span>
              <p className="min-w-0 truncate text-sm font-semibold">@{c.ownerName}</p>
            </div>
            <p className="text-xs text-muted-foreground">{c.items} public item{c.items === 1 ? "" : "s"}</p>
            {(c.offers || c.trades) && (
              <p className="mt-auto flex flex-wrap gap-1">
                {c.offers && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{tx("Open to offers")}</span>}
                {c.trades && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">{tx("Open to trades")}</span>}
              </p>
            )}
          </div>
        </Link>
      ))}
    </div>
  );
}
