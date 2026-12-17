import { StorageImage } from '@/components/StorageMedia';
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed, matchesDiscoveryTerm } from "@/lib/discoveryPreferences";
import { ReelThumb } from "@/components/HomeReels";
import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Clapperboard, Gem, Package, Radio, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { HomeNote, HOME_ROW, RailEnd } from "@/components/HomeSection";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { mixRecommended, REC_KIND_LABEL, type RecItem } from "@/lib/homeRecommended";
import { getHomeBazaarPicks } from "@/lib/homeRecommended.functions";
import { getVaultDiscovery } from "@/lib/vaultPublic.functions";
import { vaultCategoryKey } from "@/lib/vaultPublic";
import { loadReelPosts } from "@/lib/feedProfilePosts.functions";
import { reelsFromPosts, reelTags } from "@/lib/reels";
import { AVAILABILITY_COLUMNS, listingBuyable, type AvailabilityListing } from "@/lib/listingAvailability";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { PUBLIC_LIVE_STREAM_COLUMNS } from "@/lib/liveStreamAccess";
import { useShuffleBucket } from "@/lib/shuffle";
import { tx } from "@/lib/phase2Text";
import { recommendationTopics } from "@/lib/personalizationChoices";

/** `ref` is what the card opens: an item id, or the member's username for a public Vault item. */
export type RecCard = RecItem & { ref: string; mediaId?: string; reason?: string };
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const topics = (...values: Array<string | null | undefined>) => values.flatMap((v) => (v ? [v.toLowerCase()] : []));

function CardBody({ c }: { c: RecCard }) {
  const { user } = useAuth();
  const Icon = c.kind === "reel" ? Clapperboard : c.kind === "vault" ? Gem : c.kind === "live" || c.kind === "flex" ? Radio : Package;
  return (
    <>
      <div className="relative aspect-square overflow-hidden bg-muted">
        {c.kind === "reel" && c.mediaId ? <ReelThumb mediaId={c.mediaId} viewer={user?.id} username={c.detail?.replace(/^@/, "") ?? ""} caption={c.title} /> : c.imageUrl ? <StorageImage src={c.imageUrl} alt={c.title} loading="lazy" decoding="async" className={`h-full w-full ${c.kind === "live" || c.kind === "flex" || c.kind === "vault" ? "object-cover" : "object-contain p-1"}`} />
          : <div className="flex h-full items-center justify-center bg-linear-to-b from-highlight/20 via-card to-background"><Icon className="h-8 w-8 text-highlight" aria-hidden="true" /></div>}
        <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${c.kind === "live" || c.kind === "flex" ? "bg-live text-live-foreground ring-live" : "bg-background/90 text-foreground ring-border"}`}>{REC_KIND_LABEL[c.kind]}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{c.title}</p>
        {c.reason && <p className="text-[11px] text-muted-foreground">{c.reason}</p>}
        {c.detail && <p className="mt-auto truncate text-sm font-bold text-primary">{c.detail}</p>}
      </div>
    </>
  );
}

function Card({ c, inert }: { c: RecCard; inert: boolean }) {
  const cls = "home-card group flex h-full min-w-0 flex-col overflow-hidden";
  const body = <CardBody c={c} />;
  if (inert) return <div className={cls} data-kind={c.kind}>{body}</div>;
  switch (c.kind) {
    case "marketplace": case "hub": return <Link to="/market/$id" params={{ id: c.ref }} className={cls} data-kind={c.kind}>{body}</Link>;
    case "bazaar": return <Link to="/bazaar/products/$id" params={{ id: c.ref }} className={cls} data-kind={c.kind}>{body}</Link>;
    case "vault": return <Link to="/@{$username}" params={{ username: c.ref }} className={cls} data-kind={c.kind}>{body}</Link>;
    case "live": case "flex": return <Link to="/live/$id" params={{ id: c.ref }} className={cls} data-kind={c.kind}>{body}</Link>;
    case "reel": return <Link to="/reels" search={{ reel: c.ref }} className={cls} data-kind={c.kind}>{body}</Link>;
  }
}

/**
 * Homepage Recommended For You: eligible items from the Marketplace, PB Store, PB Bazaar, public Vaults,
 * Live Auctions, Flex Live and Reels, the member's interests first. Every source is read with its own
 * public-visibility and availability rules, and a source that cannot be read is simply left out.
 */
export function HomeRecommended({ interests, exclude, limit = 10, sample }: { interests: string[]; exclude: string[]; limit?: number; /** Development-only sample content for layout review. */ sample?: RecCard[] | undefined }) {
  const { user, loading } = useAuth();
  const { preferences, learned } = useDiscoveryPreferences();
  const bazaar = useServerFn(getHomeBazaarPicks), vault = useServerFn(getVaultDiscovery), reels = useServerFn(loadReelPosts);
  const bucket = useShuffleBucket();
  const q = useQuery({
    queryKey: ["home-recommended", user?.id ?? "guest"], enabled: !loading && !sample, staleTime: 60_000,
    queryFn: async (): Promise<RecCard[]> => {
      const now = new Date().toISOString();
      const [listings, shop, vaults, shows, clips] = await Promise.allSettled([
        supabase.from("listings").select(`${AVAILABILITY_COLUMNS},title,image_url,seller_id,channel,price,buy_now_price,current_bid,starting_bid,is_auction,listing_type,accepts_offers,category,department,is_demo` as "*")
          .eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", now)
          .not("auction_status", "in", "(draft,private,cancelled)").order("created_at", { ascending: false }).limit(80),
        bazaar(), vault(),
        supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as "*").eq("status", "live").eq("is_demo", false).eq("is_private", false).limit(20),
        reels({ data: { before: null } }),
      ]);
      const out: RecCard[] = [];
      if (listings.status === "fulfilled" && !listings.value.error) {
        type L = AvailabilityListing & { id: string; title: string; image_url: string | null; seller_id: string | null; channel: string | null; category: string | null; department: string | null };
        for (const l of (listings.value.data ?? []) as unknown as L[]) {
          if (!isPublicListingVisible(l as never) || !listingBuyable(l)) continue;
          const d = getListingPriceDisplay(l as never, true);
          out.push({ id: l.id, ref: l.id, kind: l.channel === "pb_store" ? "hub" : "marketplace", title: l.title, imageUrl: l.image_url, ownerId: l.seller_id,
            detail: d.kind === "offer" ? tx("Make Offer") : `${d.label}${d.suffix ? ` ${d.suffix}` : ""}`, topics: topics(l.category, l.department) });
        }
      }
      if (shop.status === "fulfilled" && shop.value.ok) for (const p of shop.value.items) out.push({ id: p.id, ref: p.id, kind: "bazaar", title: p.title, imageUrl: p.imageUrl, ownerId: null, detail: money(p.priceCents), topics: topics(p.department) });
      if (vaults.status === "fulfilled" && vaults.value.ok) for (const v of vaults.value.discovery.recent) {
        if (!v.ownerName || v.ownerId === user?.id) continue;
        out.push({ id: v.id, ref: v.ownerName, kind: "vault", title: v.name, imageUrl: v.imageUrl, ownerId: v.ownerId, detail: `@${v.ownerName}`, topics: topics(v.category, vaultCategoryKey(v.category)) });
      }
      if (shows.status === "fulfilled" && !shows.value.error) {
        type S = { id: string; title: string; thumbnail_url: string | null; seller_id: string; stream_type: string | null; category: string | null };
        for (const s of (shows.value.data ?? []) as unknown as S[]) out.push({ id: s.id, ref: s.id, kind: s.stream_type === "show_off" ? "flex" : "live", title: s.title, imageUrl: s.thumbnail_url, ownerId: s.seller_id, detail: tx("Live now"), topics: topics(s.category) });
      }
      if (clips.status === "fulfilled") for (const r of reelsFromPosts(clips.value.posts ?? []).slice(0, 20)) {
        if (r.mine) continue;
        out.push({ id: r.id, ref: r.id, mediaId: r.mediaId, kind: "reel", title: r.caption || tx("Reel by @{{name}}", { name: r.username }), imageUrl: null, ownerId: r.userId, detail: `@${r.username}`, topics: reelTags(r.caption).map((t) => t.toLowerCase()) });
      }
      return out;
    },
  });
  const interestKey = interests.join(","), excludeKey = exclude.join(",");
  const pool = sample ?? q.data;
  const shown = useMemo(() => {
    const chosen = preferences.enabled && interestKey ? interestKey.split(",") : [];
    const eligible = (pool ?? []).filter(c => c.kind !== "hub" && discoveryAllowed(preferences, c.title, c.topics));
    const personalized = eligible.map(c => ({ ...c, topics: recommendationTopics(c.title, c.topics, chosen) }));
    const ranked = personalized.map(c => ({ ...c, topics: [...c.topics, ...learned.filter(term => matchesDiscoveryTerm(c.title, term))] }));
    return (mixRecommended(ranked, { interests: [...chosen, ...learned], skipIds: excludeKey ? excludeKey.split(",") : [], limit, seed: bucket }) as RecCard[]).map(c => ({ ...c, reason: c.topics.some(t => chosen.includes(t)) ? tx("Based on your chosen interests") : learned.some(t => matchesDiscoveryTerm(c.title, t)) ? tx("Based on your viewing activity") : tx("Explore something new") }));
  }, [pool, interestKey, excludeKey, limit, bucket, preferences, learned]);
  if (!sample && q.isError) return <HomeNote role="alert" tone="error">{tx("Recommendations couldn’t load.")}</HomeNote>;
  if (!pool) return <HomeNote icon={Sparkles} role="status">{tx("Loading recommendations…")}</HomeNote>;
  if (!shown.length) return <HomeNote icon={Sparkles}>{tx(HOME_EMPTY_TEXT.recommended)}</HomeNote>;
  return <div className={HOME_ROW} data-testid="home-recommended">{shown.map((c) => <Card key={`${c.kind}:${c.id}`} c={c} inert={!!sample} />)}<RailEnd /></div>;
}
