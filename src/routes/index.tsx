import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShuffleBucket, shuffleBy } from "@/lib/shuffle";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { ArrowLeftRight, Newspaper, LayoutGrid, Radio, ChevronRight, Heart, Sparkles, Flame, Users, Gavel, ShoppingBag, Package, Lock, Compass } from "lucide-react";
import { useTour } from "@/components/MascotGuide";
import { useAuth } from "@/hooks/useAuth";
import { Link as RLink } from "@tanstack/react-router";
import { HomeHero } from "@/components/HomeHero";
import { SellerBadge } from "@/components/SellerBadge";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import PublicLanding from "@/components/PublicLanding";
import { isTutorialMode } from "@/lib/tutorialMode";
import { useRealtimeChannel } from "@/lib/realtime";
import { StoryRail } from "@/components/StoryRail";
import { prioritizeInterestListings } from '@/lib/departmentInterests';
import { Button } from '@/components/ui/button';
import { PUBLIC_LIVE_STREAM_COLUMNS } from '@/lib/liveStreamAccess';
import { HomeSocialPreview } from '@/components/HomeSocialPreview';
import { HomeFeaturedStores, HomeUpcomingShows } from '@/components/HomeDiscoverySections';
import { useQuery } from '@tanstack/react-query';
import { HomeSection, HomeNote, HOME_CARD_GRID } from '@/components/HomeSection';

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({
    meta: [
      { title: "PullBid Live — Discover, Collect, Shop & Connect" },
      { name: "description", content: "Shop products and collectibles across PullBid Live departments, discover sellers and watch live auctions." },
      { property: "og:title", content: "PullBid Live — Discover, Collect, Shop & Connect" },
      { property: "og:description", content: "Explore category shopping, live auctions and collectible discoveries on PullBid Live." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function Section({ title, to, children, viewLabel }: any) {
  const { t } = useTranslation();
  const label = viewLabel ?? t("common.viewMore");
  return (
    <section className="mb-5">
      <div className="mb-2 flex items-center justify-between px-4">
        <h2 className="text-base font-bold tracking-tight">{title}</h2>
        <Link to={to} className="flex items-center gap-0.5 text-xs font-semibold text-primary hover:text-primary-glow transition-colors">
          {label} <ChevronRight className="h-3 w-3" />
        </Link>
      </div>
      {children}
    </section>
  );
}

function Home() {
  const { profile, user } = useAuth();
  const { t } = useTranslation();
  const [hubTab, setHubTab] = useState<HubKey>("all");
  const [tradeAll, setTradeAll] = useState<any[]>([]);
  // messaging, follow/like, and selling are still gated server-side and redirect
  // to /auth from their respective handlers.
  const interests = (profile?.interests as string[] | undefined) || [];
  const [streamsAll, setStreamsAll] = useState<any[]>([]);
  const [showOffAll, setShowOffAll] = useState<any[]>([]);
  const [listingReadFailed, setListingReadFailed] = useState(false);
  const [listingsAll, setListingsAll] = useState<any[]>([]);
  const [vaultAll, setVaultAll] = useState<any[]>([]);
  const [stats, setStats] = useState<{live:number|null;collectors:number|null;listings:number|null}>({ live: null, collectors: null, listings: null });
  const [vaultReadFailed,setVaultReadFailed] = useState(false);
  const [liveReadState, setLiveReadState] = useState<'pending' | 'ready' | 'error'>('pending');
  const [flexReadState, setFlexReadState] = useState<'pending' | 'ready' | 'error'>('pending');
  const bucket = useShuffleBucket();

  // Shuffle every 5 min via bucket; slice for display.
  const streams = useMemo(() => shuffleBy(streamsAll, bucket).slice(0, 6), [streamsAll, bucket]);
  const showOffStreams = useMemo(() => shuffleBy(showOffAll, bucket + 1).slice(0, 6), [showOffAll, bucket]);
  const listings = useMemo(() => prioritizeInterestListings(shuffleBy(listingsAll, bucket + 2), interests).slice(0, 20), [listingsAll, bucket, interests.join(',')]);
  const trending = useMemo(() => listingsAll.filter(l => l.is_auction && Number(l.current_bid) > Number(l.starting_bid ?? 0)).sort((a,b) => Number(b.current_bid) - Number(a.current_bid)).slice(0, 5), [listingsAll]);
  const vault = useMemo(() => shuffleBy(vaultAll, bucket + 4).slice(0, 10), [vaultAll, bucket]);
  const tradeCards = useMemo(() => shuffleBy(tradeAll, bucket + 5).slice(0, 20), [tradeAll, bucket]);

  const liveStreams = useMemo(() => [...new Map([...streams, ...showOffStreams].map(s => [s.id,s])).values()], [streams,showOffStreams]);
  const viewers = useQuery({ queryKey: ['home-live-viewers', liveStreams.map(s => s.id).join(',')], enabled: liveStreams.length > 0, refetchInterval: 30_000, queryFn: async () => {
    const result = await supabase.rpc('live_stream_viewer_counts', { _stream_ids: liveStreams.map(s => s.id) });
    if (result.error) throw new Error('Viewer counts unavailable.');
    return new Map((result.data ?? []).map(row => [row.stream_id, row.viewers]));
  } });
  const [rtTick, setRtTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLiveReadState('pending');
      setFlexReadState('pending');
      // Each homepage section loads on its own, at the same time, and shows as soon as it arrives.
      const liveSection = (async () => {
        let sQ = supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq("status", "live").eq('is_demo',false).eq('is_private',false).order("promotion_score", { ascending: false }).order("created_at", { ascending: false }).limit(40);
        if (interests.length > 0) sQ = sQ.in("category", interests);
        const { data: sData, error: sError } = await sQ;
        if (cancelled) return;
        setLiveReadState(sError ? 'error' : 'ready');
        if (!sError && (sData?.length || 0) === 0 && interests.length > 0) {
          const { data: fallback, error: fallbackError } = await supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq("status", "live").eq('is_demo',false).eq('is_private',false).order("promotion_score", { ascending: false }).order("created_at", { ascending: false }).limit(40);
          if (cancelled) return;
          setLiveReadState(fallbackError ? 'error' : 'ready');
          setStreamsAll(fallback || []);
        } else setStreamsAll(sData || []);
      })();
      const flexSection = (async () => {
        const { data: showData, error: showError } = await supabase.from("live_streams")
          .select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq("status", "live").eq('is_demo',false).eq("stream_type", "show_off").eq("is_private", false)
          .order("created_at", { ascending: false }).limit(40);
        if (cancelled) return;
        setShowOffAll(showData || []);
        setFlexReadState(showError ? 'error' : 'ready');
      })();
      const listingSection = (async () => {
        // Marketplace only, and only listings any visitor could see: staff sessions can read expired/private rows, which must never surface here.
        const liveListings = () => supabase.from("listings").select("id,title,image_url,seller_id,price,buy_now_price,is_auction,listing_type,accepts_offers,accepts_trades,current_bid,starting_bid,created_at,quantity,sold_count").eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", new Date().toISOString()).not("auction_status", "in", "(draft,private,cancelled)").order("created_at", { ascending: false }).limit(80);
        let lQ = liveListings();
        const { data: lData, error: lError } = await lQ;
        setListingReadFailed(!!lError);
        if (cancelled) return;
        setListingsAll((lData || []).filter(isPublicListingVisible).filter(notDemo));
      })();

      // Vault showcases and the member count are readable by signed-in members only.
      if (user) supabase.from("vault_cards")
        .select("*, profiles:user_id(id, username)")
        .eq("visibility", "public").eq("is_demo", false)
        .order("created_at", { ascending: false }).limit(60)
        .then(({ data,error }) => {if (!cancelled) {setVaultAll((data || []).filter(notDemo));setVaultReadFailed(!!error);}});
      if (user) supabase.from("vault_cards")
        .select("id, name, image_url, market_price, estimated_value, profiles:user_id(id, username)")
        .eq("visibility", "public").eq("is_demo", false).eq("accept_trades", true)
        .order("created_at", { ascending: false }).limit(40)
        .then(({ data }) => { if (!cancelled) setTradeAll((data || []).filter(notDemo)); });

      const [{ count: liveCount }, { count: collectorCount }, { count: listingCount }] = await Promise.all([
        supabase.from("live_streams").select("id", { count: "exact", head: true }).eq("status", "live").eq('is_demo',false).eq('is_private',false),
        user ? supabase.from("profiles").select("*", { count: "exact", head: true }) : { count: null },
        supabase.from("listings").select("id", { count: "exact", head: true }).eq("channel", "marketplace").eq("visibility", "public").eq("is_demo", false).is("closed_at", null).gt("expires_at", new Date().toISOString()),
      ]);
      if (!cancelled) setStats({ live: liveCount, collectors: collectorCount, listings: listingCount });
      await Promise.all([liveSection, flexSection, listingSection]);
    };
    load();
    return () => { cancelled = true; };
  }, [interests.join(","), rtTick, user?.id]);
  useRealtimeChannel({ name: "home-discover" }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "live_streams" } as any, () => setRtTick((n) => n + 1))
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "listings" } as any, () => setRtTick((n) => n + 1)));

  return (
    <AppShell fullBleed>
    <div className="w-full">
      {/* HERO */}
      <HomeHero signedIn={!!user} extras={<>
        <div className="flex max-w-full flex-wrap items-center justify-center gap-x-5 gap-y-1 rounded-full border border-gold/30 bg-card/40 px-6 py-2 text-[11px] shadow-[var(--shadow-xs)] backdrop-blur">
          <InlineStat value={stats.live} label={t("home.stats_live")} accent />
          <span aria-hidden="true" className="h-4 w-px bg-gold/30" />
          {stats.collectors !== null && (<>
            <InlineStat value={stats.collectors} label={t("home.stats_collectors")} />
            <span aria-hidden="true" className="h-4 w-px bg-gold/30" />
          </>)}
          <InlineStat value={stats.listings} label={t("home.stats_listings")} />
          {profile && (profile.current_streak ?? 0) > 0 && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-orange-500/15 px-2.5 py-1 text-xs font-bold text-orange-500" title={`Longest streak: ${profile.longest_streak ?? 0} days`}>
              <Flame className="h-3.5 w-3.5" /> {profile.current_streak}d
            </span>
          )}
        </div>
        {profile && interests.length === 0 && (
          <RLink to="/onboarding" className="mt-3 flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 p-2.5 text-xs font-semibold text-primary">
            <Sparkles className="h-4 w-4" /> {t("home.personalize_cta")}
          </RLink>
        )}
      </>} />

      <div className="sticky top-0 z-10 border-t border-border bg-background/85 backdrop-blur" aria-label="Discover">
        <div className="mx-auto w-full max-w-7xl px-4 py-3 lg:px-6">
          <div role="tablist" className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-2xl bg-card p-1 ring-1 ring-border">
            {HUB_TABS.map((h) => (
              <button key={h.key} role="tab" aria-selected={hubTab === h.key} onClick={() => setHubTab(h.key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${hubTab === h.key ? "bg-gradient-to-r from-primary to-primary-glow text-primary-foreground shadow-[var(--shadow-primary)]" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
                <h.icon className="h-3.5 w-3.5" />{h.label}
                {h.key === "live" && (stats.live ?? 0) > 0 && <span className="h-1.5 w-1.5 rounded-full bg-live live-pulse" />}
              </button>
            ))}
          </div>
        </div>
      </div>

        {(hubTab === "all" || hubTab === "live") && (
          <HomeSection title="Live Now" subtitle="Shows streaming right now" to="/live" show={hubTab === "all"} icon={Radio} accent="live">
            {liveReadState === 'pending' ? <HomeNote role="status">Loading live shows…</HomeNote> : liveReadState === 'error' ? <HomeNote role="alert">Live shows are unavailable. <Button variant="link" onClick={() => setRtTick(tick => tick + 1)}>Retry</Button></HomeNote> : (streams.length + showOffStreams.length) === 0 ? (
              <div className="grid items-center gap-3 rounded-2xl border border-dashed border-border bg-linear-to-r from-live/10 via-transparent to-highlight/10 px-5 py-4 text-center sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:text-left">
                <Radio className="mx-auto h-8 w-8 text-live" />
                <div className="min-w-0"><p className="text-sm font-bold">No one is live right now</p>
                <p className="text-xs text-muted-foreground">Be the first to go live and grab the spotlight.</p></div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button asChild size="sm"><Link to={user ? "/sell" : "/auth"}><Radio className="mr-1 h-3.5 w-3.5" />{user ? "Go Live now" : "Sign in to go live"}</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link to="/shows">Upcoming shows</Link></Button>
                </div>
              </div>
            ) : (
              <>
              {liveStreams[0] && (() => { const f = liveStreams[0]; return (
                <Link to="/live/$id" params={{ id: f.id }} aria-label={`Featured live show: ${f.title}`} className="pb-hero group mb-4 grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center sm:p-4">
                  <div className="relative aspect-video overflow-hidden rounded-xl bg-muted ring-1 ring-highlight/50">
                    <SafeImg src={f.thumbnail_url} alt={f.title} />
                    <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-live px-2 py-1 text-xs font-bold text-live-foreground"><span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" />{f.stream_type === "show_off" ? "FLEX LIVE" : "LIVE"}</span>
                  </div>
                  <div className="min-w-0 space-y-2">
                    <p className="line-clamp-2 text-xl font-black leading-tight sm:text-2xl">{f.title}</p>
                    <SellerBadge sellerId={f.seller_id} linkable={false} />
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="inline-flex items-center gap-1.5 font-bold text-primary"><Users className="h-4 w-4" />{viewers.data?.has(f.id) ? `${viewers.data.get(f.id)} watching` : 'Viewer count unavailable'}</span>
                      {Number(f.current_bid) > 0 && <span className="inline-flex items-center gap-1.5"><Gavel className="h-4 w-4" />Current bid ${Number(f.current_bid).toFixed(0)}</span>}
                    </p>
                    <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground shadow-[var(--shadow-primary)]">Watch Live Now <ChevronRight className="h-4 w-4" /></span>
                  </div>
                </Link>
              ); })()}
              <div className={HOME_CARD_GRID}>
                {liveStreams.slice(1, hubTab === "all" ? 6 : 16).map((s) => (
                  <Link key={s.id} to="/live/$id" params={{ id: s.id }} className="group min-w-0">
                    <div className="home-card relative aspect-[3/4] overflow-hidden bg-muted">
                      <SafeImg src={s.thumbnail_url} alt={s.title} />
                      <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-live px-2 py-0.5 text-[10px] font-bold text-live-foreground">
                        <span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" /> {s.stream_type === "show_off" ? "FLEX" : "LIVE"}
                      </div>
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-background/95 to-transparent p-2.5">
                        <p className="line-clamp-1 text-sm font-bold">{s.title}</p>
                        {Number(s.current_bid) > 0 && <p className="text-xs font-semibold text-primary">${Number(s.current_bid).toFixed(0)}</p>}
                      </div>
                    </div>
                    <div className="mt-2"><SellerBadge sellerId={s.seller_id} linkable={false} /></div>
                    <p className="mt-1 text-xs text-muted-foreground">{viewers.data?.has(s.id) ? `${viewers.data.get(s.id)} viewers` : 'Viewer count unavailable'}</p>
                  </Link>
                ))}
              </div>
              </>
            )}
          </HomeSection>
        )}

        {(hubTab === "all" || hubTab === "market") && (
          <HomeSection title="Trending Products" subtitle="Popular items collectors are bidding on right now" to="/market" show={hubTab === "all"} icon={Gavel}>
            <div className={HOME_CARD_GRID}>
              {listingReadFailed ? <HomeNote role="alert" tone="error">Marketplace products couldn’t load.</HomeNote> : trending.length === 0 && <HomeNote icon={Gavel}>No products with current bidding activity yet.</HomeNote>}
              {trending.slice(0, hubTab === "all" ? 5 : 20).map((l) => <ProductCard key={l.id} listing={l} />)}
            </div>
          </HomeSection>
        )}

        {(hubTab === "all" || hubTab === "feed") && (
          <HomeSection title="Community Feed" subtitle="Latest posts, drops and collector talk from members" to="/feed" icon={Newspaper} accent="highlight" action={
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <Button asChild variant="outline" size="sm"><Link to="/feed" hash="feed-composer">Share a Post</Link></Button>
              <Link to="/feed" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 hover:bg-primary/10">See all <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
            </div>
          }><HomeSocialPreview /></HomeSection>
        )}
        {hubTab === "all" && <>
          <HomeSection title="Recently Added" subtitle="Newest Marketplace listings" to="/market" icon={Package}>
            {listingReadFailed ? <HomeNote role="alert" tone="error">New listings couldn't load.</HomeNote> : <div className={HOME_CARD_GRID}>
              {!listingsAll.length && <HomeNote icon={Package}>No new listings available yet.</HomeNote>}
              {listingsAll.slice(0, 10).map(l => <ProductCard key={l.id} listing={l} />)}
            </div>}
          </HomeSection>
          <HomeSection title="Recently Sold" subtitle="Completed, paid sales only" to="/market" icon={ShoppingBag}>
            <HomeNote icon={ShoppingBag}>Verified completed sales are currently unavailable.</HomeNote>
          </HomeSection>
          <HomeSection title="Top Sellers & Featured Stores" subtitle="Approved public stores" to="/bazaar" icon={Users}>
            <HomeFeaturedStores />
          </HomeSection>
          <HomeSection title="Upcoming Live Shows" subtitle="Scheduled by sellers" to="/shows" icon={Radio} accent="live"><HomeUpcomingShows /></HomeSection>
        </>}
        {(hubTab === "all" || hubTab === "stories") && (
          <HomeSection title="Stories" to="/stories" show={hubTab === "all"} icon={Sparkles} accent="highlight">
            <StoryRail />
          </HomeSection>
        )}

        {(hubTab === "all" || hubTab === "trade") && (
          <HomeSection title="Open for trade" subtitle="Vault items members are open to trading" to="/trades" show={hubTab === "all"} icon={ArrowLeftRight}>
            {tradeCards.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/40 p-8 text-center">
                <ArrowLeftRight className="h-8 w-8 text-primary" />
                <p className="text-sm font-bold">No items listed for trade yet</p>
                <p className="text-xs text-muted-foreground">Mark items in your Vault as “Open to trade” and they will show up here.</p>
                <div className="flex gap-2"><Button asChild size="sm"><Link to="/trades">Create a trade</Link></Button><Button asChild size="sm" variant="outline"><Link to="/vault">Open my Vault</Link></Button></div>
              </div>
            ) : (
              <div className={HOME_CARD_GRID}>
                {tradeCards.slice(0, hubTab === "all" ? 5 : 20).map((v) => (
                  <Link key={v.id} to="/trades/discover" className="home-card group flex min-w-0 flex-col overflow-hidden">
                    <div className="relative aspect-[3/4] overflow-hidden bg-muted">
                      <SafeImg src={v.image_url} alt={v.name} contain />
                      <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">TRADE</span>
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-1 text-sm font-semibold">{v.name}</p>
                      {v.profiles?.username && <p className="line-clamp-1 text-xs text-muted-foreground">@{v.profiles.username}</p>}
                      {Number(v.market_price || v.estimated_value) > 0 && <p className="mt-1 text-sm font-bold text-primary">≈ ${Number(v.market_price || v.estimated_value).toFixed(2)}</p>}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </HomeSection>
        )}

        {hubTab === "all" && vault.length > 0 && (
          <HomeSection title={t("home.section_vault")} to="/discover" icon={Lock}>
            <div className={HOME_CARD_GRID}>
              {vault.slice(0, 5).map((v) => (
                <div key={v.id} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-card)]">
                  <div className="aspect-[3/4] overflow-hidden bg-muted"><SafeImg src={v.image_url} alt={v.name} contain /></div>
                  <div className="p-3">
                    <p className="line-clamp-1 text-sm font-semibold">{v.name}</p>
                    {v.profiles?.username && <Link to="/@{$username}" params={{ username: v.profiles.username }} className="line-clamp-1 text-xs font-semibold text-primary hover:underline">@{v.profiles.username}</Link>}
                  </div>
                </div>
              ))}
            </div>
          </HomeSection>
        )}

      <DivisionGrid />
      <footer className="border-t border-border px-4 py-8 text-center text-[11px] text-muted-foreground">
        <div className="flex items-center justify-center gap-1.5">
          <Users className="h-3 w-3" /> {t("home.footer_built_by")}
        </div>
        <p className="mt-1">© {new Date().getFullYear()} PullBid Live</p>
      </footer>
    </div>
    </AppShell>
  );
}

/** One product card for every homepage product section: same image area, title, price and seller rows. */
function ProductCard({ listing: l }: { listing: any }) {
  const { t } = useTranslation();
  const display = getListingPriceDisplay(l, true);
  return (
    <Link to="/market/$id" params={{ id: l.id }} className="home-card group flex h-full min-w-0 flex-col overflow-hidden">
      <div className="aspect-square overflow-hidden bg-muted"><SafeImg src={l.image_url} alt={l.title} contain /></div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{l.title}</p>
        {display.kind === "offer" ? (
          <span className="inline-flex w-fit rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">{t("home.make_offer")}</span>
        ) : (
          <p className="text-base font-black text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>
        )}
        <div className="mt-auto pt-1"><SellerBadge sellerId={l.seller_id} linkable={false} className="max-w-full flex-wrap" /></div>
      </div>
    </Link>
  );
}


function InlineStat({ value, label, accent }: { value: number|null; label: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-center gap-1.5 whitespace-nowrap">
      <span aria-label={value === null ? `${label} unavailable` : undefined} className={`text-sm font-black tabular-nums ${accent ? "text-primary" : ""}`}>{value?.toLocaleString() ?? '—'}</span>
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
    </div>
  );
}

type HubKey = "all" | "live" | "market" | "trade" | "feed" | "stories";
const HUB_TABS: { key: HubKey; label: string; icon: any }[] = [
  { key: "all", label: "For you", icon: LayoutGrid },
  { key: "live", label: "Live auctions", icon: Radio },
  { key: "market", label: "Market", icon: Gavel },
  { key: "trade", label: "PB Trade", icon: ArrowLeftRight },
  { key: "feed", label: "News feed", icon: Newspaper },
  { key: "stories", label: "Stories", icon: Sparkles },
];

function notDemo(row: any) {
  if (row?.is_demo) return false;
  const u = row?.profiles?.username || row?.seller_username || "";
  return !/^demo[_-]/i.test(u);
}

function timeAgo(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m}m`; const h = Math.floor(m / 60); if (h < 24) return `${h}h`; return `${Math.floor(h / 24)}d`;
}

function SafeImg({ src, alt, contain }: { src?: string | null; alt: string; contain?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-primary/20 via-card to-accent p-3 text-center">
      <Package className="h-7 w-7 text-primary/70" />
      <span className="line-clamp-2 text-[10px] font-semibold text-muted-foreground">{alt}</span>
    </div>
  );
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`h-full w-full transition duration-300 group-hover:scale-105 ${contain ? "object-contain p-1" : "object-cover"}`} />;
}

const DIVISIONS = [
  { key: "live", to: "/live", icon: Radio, name: "Live", desc: "Live shows, hosts and real-time auctions." },
  { key: "market", to: "/market", icon: Gavel, name: "Marketplace", desc: "Buy and sell collectibles with other collectors." },
  { key: "bazaar", to: "/bazaar", icon: ShoppingBag, name: "PB Bazaar", desc: "Everyday merchandise at fixed prices." },
  { key: "store", to: "/shop", icon: Package, name: "PB Store", desc: "New trading cards and sealed products.", soon: true },
  { key: "social", to: "/feed", icon: Users, name: "PB Social", desc: "Collectors, stories and community posts." },
  { key: "vault", to: "/vault", icon: Lock, name: "Vault", desc: "Organize your card collection." },
] as const;

function DivisionGrid() {
  const { startTour } = useTour();
  const { t } = useTranslation();
  return (
    <HomeSection title={t("home.explore_title", "Explore PullBid Live")} subtitle="Every part of PullBid Live in one place" icon={Compass} dataTour="divisions" action={
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => startTour("platform-quick", true)}><Compass className="mr-1 h-3.5 w-3.5" />{t("home.quick_tour", "Quick Tour")}</Button>
        <Button size="sm" variant="outline" onClick={() => startTour("platform-full", true)}>{t("home.full_tour", "Full Tour")}</Button>
      </div>
    }>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {DIVISIONS.map((d) => (
          <Link key={d.key} to={d.to} data-tour={`div-${d.key}`} className="home-card group p-4">
            <d.icon className="h-5 w-5 text-primary" />
            <p className="mt-2 flex items-center gap-1.5 text-sm font-bold">{t(`home.div_${d.key}_name`, d.name)}{"soon" in d && d.soon && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase text-muted-foreground">{t("home.soon", "Soon")}</span>}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{t(`home.div_${d.key}_desc`, d.desc)}</p>
          </Link>
        ))}
      </div>
    </HomeSection>
  );
}
