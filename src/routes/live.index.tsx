import { KoRequestDialog } from "@/components/live/KoRequestDialog";
import { LiveShowCover } from "@/components/LiveShowCover";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { rankLiveShows, showTier } from "@/lib/liveShowRanking";
import { PromoCountdown, useExpiryTick } from "@/components/PromoCountdown";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useEffect, useMemo, useState } from "react";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Radio, Calendar, Plus, X, Trash2, Users, Share2, UserCheck, Flame, Zap, Check, LayoutGrid, Layers, Gavel, Play } from "lucide-react";
import { PageHero, HeroStat, SectionHeading, EmptyPanel } from "@/components/PageKit";
import { toast } from "sonner";
import { LISTING_CATEGORIES, categoryEmoji, categoryLabel } from "@/lib/listingCategories";
import { STREAM_TYPES, TCG_TAGS } from "@/lib/streamTaxonomy";
import { chosenCategories } from "@/lib/liveCategories";
import { SellerBadge } from "@/components/SellerBadge";
import { WatchTutorial } from "@/components/WatchTutorial";
import { useRealtimeChannel } from "@/lib/realtime";
import { ShareLiveModal } from "@/components/ShareLiveModal";
import { BookmarkButton } from "@/components/BookmarkButton";
import { InternationalBadge } from "@/components/InternationalBadge";
import { Button } from '@/components/ui/button';
import { PUBLIC_LIVE_STREAM_COLUMNS } from '@/lib/liveStreamAccess';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export const Route = createFileRoute("/live/")({ component: LiveList,head:()=>({meta:[{title:'Discover Live — PullBid Live'},{name:'description',content:'Watch, shop, bid and connect in real time: live shows and upcoming streams on PullBid Live.'},{property:'og:title',content:'Discover Live — PullBid Live'},{property:'og:description',content:'Browse live auctions and upcoming shows without demo activity counted as real broadcasts.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}) });

type Stream = { id: string; title: string; thumbnail_url: string | null; current_bid: number; ends_at: string | null; category: string | null; seller_id: string; stream_type?: string | null; tcg_tags?: string[] | null; ships_internationally?: boolean | null; promotion_active_until?: string | null; free_promotion_until?: string | null };
type Show = {
  id: string; seller_id: string; seller_username: string; title: string;
  description: string | null; thumbnail_url: string | null; category: string | null;
  scheduled_for: string;
};

type ViewerBucket = "any" | "intimate" | "warm" | "hot";

function fmtCountdown(target: string) {
  const ms = new Date(target).getTime() - Date.now();
  if (ms <= 0) return "Starting…";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function StreamCountdown({ endsAt }: { endsAt: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return <span className="text-destructive">Ended</span>;
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return <span>{m}:{sec.toString().padStart(2, "0")}</span>;
}

function LiveList() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const { preferences } = useDiscoveryPreferences();
  const [tab, setTab] = useState<"live" | "scheduled" | "following" | "popular">("live");
  // The list this member was shown in this tab within the last two minutes stays on screen while it is read again.
  // It is kept per member (blocks and test accounts give each viewer a different list) and an older one is not
  // shown, because a show that has since ended must not look live. Visitors always load it fresh.
  const shownBefore = useRef(recallPage<{ streams: Stream[]; shows: Show[]; counts: Record<string, number> }>(user?.id, "live-list", 120_000)).current;
  const hasList = useRef(!!shownBefore);
  // The list is read by a function created on the first draw, before the account is known; this always holds the current member.
  const viewerId = useRef(user?.id); viewerId.current = user?.id;
  const [streams, setStreams] = useState<Stream[]>(shownBefore?.streams ?? []);
  const [liveLoading, setLiveLoading] = useState(!shownBefore);
  const [liveError, setLiveError] = useState(false);
  const promotionNow = useExpiryTick(streams.flatMap(s => [s.promotion_active_until, s.free_promotion_until]));
  const [viewerCounts, setViewerCounts] = useState<Record<string, number>>(shownBefore?.counts ?? {});
  const [shows, setShows] = useState<Show[]>(shownBefore?.shows ?? []);
  const [composeOpen, setComposeOpen] = useState(false);
  const [koRequestOpen, setKoRequestOpen] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", category: "", thumbnail_url: "", date: "", time: "" });
  const [recurring, setRecurring] = useState(false);
  const [weeks, setWeeks] = useState("4");
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const [days, setDays] = useState<number[]>([]);
  // Filters
  const [catFilter, setCatFilter] = useState<string>("all");
  const [tcgFilter, setTcgFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [viewerBucket, setViewerBucket] = useState<ViewerBucket>("any");
  const [shareTarget, setShareTarget] = useState<Stream | null>(null);

  async function load() {
    // A list already on screen stays there while it is refreshed; "Checking live shows…" is only for an empty page.
    if (!hasList.current) setLiveLoading(true);
    const [{ data: s, error: streamError }, { data: sh }] = await Promise.all([
      supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq("status", "live").eq('is_demo',false).eq('is_private',false).neq("mode", "show_off").order("created_at", { ascending: false }),
      supabase.from("scheduled_shows").select("*").gte("scheduled_for", new Date().toISOString()).order("scheduled_for", { ascending: true }),
    ]);
    setStreams((s as Stream[]) || []);
    setLiveError(!!streamError);
    setLiveLoading(false);
    hasList.current = !streamError;
    setShows((sh as Show[]) || []);

    // Viewer counts: presence rows seen in last 90s
    const liveIds = ((s as Stream[]) || []).map((x: any) => x.id);
    const { data: pres } = liveIds.length
      ? await (supabase.rpc as any)("live_stream_viewer_counts", { _stream_ids: liveIds })
      : { data: [] as any[] };
    const counts: Record<string, number> = {};
    (pres || []).forEach((r: any) => { counts[r.stream_id] = r.viewers; });
    setViewerCounts(counts);
    if (!streamError) rememberPage(viewerId.current, "live-list", { streams: (s as Stream[]) || [], shows: (sh as Show[]) || [], counts });
  }

  // Categories actually present in current live streams (so the filter only shows useful options)
  const activeCategories = useMemo(() => {
    const set = new Set<string>();
    streams.forEach((s) => { if (s.category) set.add(s.category); });
    return Array.from(set);
  }, [streams]);

  const filteredStreams = useMemo(() => {
    return streams.filter((s) => {
      if (!discoveryAllowed(preferences, s.title, [s.category, ...(s.tcg_tags ?? [])], catFilter !== "all" || tcgFilter !== "all")) return false;
      if (catFilter !== "all" && s.category !== catFilter) return false;
      if (typeFilter !== "all" && (s.stream_type || "auction") !== typeFilter) return false;
      if (tcgFilter !== "all" && !(s.tcg_tags || []).includes(tcgFilter)) return false;
      const v = viewerCounts[s.id] || 0;
      if (viewerBucket === "intimate" && v > 10) return false;
      if (viewerBucket === "warm" && (v < 11 || v > 50)) return false;
      if (viewerBucket === "hot" && v < 51) return false;
      return true;
    });
  }, [streams, catFilter, typeFilter, tcgFilter, viewerBucket, viewerCounts, preferences]);

  // People this member follows: powers the Following tab. Null while unknown, so a failed read is never shown as "0".
  const [followingIds, setFollowingIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!user) { setFollowingIds(null); return; }
    let cancelled = false;
    supabase.from("follows").select("followee_id").eq("follower_id", user.id).limit(1000)
      .then(({ data, error }) => { if (!cancelled) setFollowingIds(error ? null : (data ?? []).map((r) => r.followee_id)); });
    return () => { cancelled = true; };
  }, [user?.id]);
  const shownStreams = useMemo(() => {
    if (tab === "following") return filteredStreams.filter((s) => followingIds?.includes(s.seller_id));
    const byViewers = (a: Stream, b: Stream) => (viewerCounts[b.id] || 0) - (viewerCounts[a.id] || 0);
    // Running paid promotions first, then free ones, then the rest; an ended promotion ranks nothing.
    return rankLiveShows(filteredStreams, promotionNow, tab === "popular" ? byViewers : undefined);
  }, [tab, filteredStreams, followingIds, viewerCounts, promotionNow]);
  const liveByCategory = useMemo(() => {
    const m = new Map<string, number>();
    streams.forEach((s) => { if (s.category) m.set(s.category, (m.get(s.category) ?? 0) + 1); });
    return m;
  }, [streams]);
  const shownShows = shows.filter(s => s.seller_id === user?.id || discoveryAllowed(preferences, `${s.title} ${s.description ?? ""}`, [s.category]));
  const featured = shownStreams[0];
  const selectClass = (on: boolean) => `h-11 w-full min-w-0 rounded-xl border px-3 text-sm font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${on ? "border-primary/70 bg-primary/15 text-primary" : "border-border bg-card"}`;

  useEffect(() => { load(); }, []);
  useRealtimeChannel({ name: "live-scheduled-shows" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "scheduled_shows" } as never, () => load()));
  useRealtimeChannel({ name: "live-streams-list" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "live_streams" } as never, () => load()));

  async function createShow() {
    if (!user || !profile) return toast.error("Sign in first");
    if (!form.title || !form.date || !form.time) return toast.error("Title, date and time required");
    const base = new Date(`${form.date}T${form.time}`);
    if (base.getTime() < Date.now()) return toast.error("Pick a future date");

    const dates: Date[] = [];
    if (recurring) {
      const w = Math.max(1, Math.min(12, Number(weeks) || 4));
      const selected = days.length ? days : [base.getDay()];
      for (let i = 0; i < w; i++) {
        for (const dow of selected) {
          const d = new Date(base);
          d.setDate(base.getDate() + i * 7 + ((dow - base.getDay() + 7) % 7));
          if (d.getTime() > Date.now()) dates.push(d);
        }
      }
    } else {
      dates.push(base);
    }

    const rows = dates.map((d) => ({
      seller_id: user.id,
      seller_username: profile.username,
      title: form.title,
      description: form.description || null,
      category: form.category || null,
      thumbnail_url: form.thumbnail_url || null,
      scheduled_for: d.toISOString(),
    }));
    const { error } = await supabase.from("scheduled_shows").insert(rows);
    if (error) return toast.error(error.message);
    toast.success(rows.length === 1 ? "Show scheduled" : `${rows.length} shows scheduled`);
    setComposeOpen(false);
    setForm({ title: "", description: "", category: "", thumbnail_url: "", date: "", time: "" });
    setRecurring(false); setDays([]); setWeeks("4");
    load();
  }

  async function deleteShow(id: string) {
    if (!confirm("Cancel this show?")) return;
    await supabase.from("scheduled_shows").delete().eq("id", id);
    load();
  }

  const streamCard = (s: Stream) => (
    <div key={s.id} className="group min-w-0">
      <Link to="/live/$id" params={{ id: s.id }} className="pb-card block overflow-hidden">
        <div className="relative aspect-video overflow-hidden bg-muted">
          <LiveShowCover sellerId={s.seller_id} cover={s.thumbnail_url} title={s.title} hlsUrl={(s as { cf_playback_hls?: string | null }).cf_playback_hls} preview className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
          <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-live px-2 py-0.5 text-[10px] font-bold text-live-foreground shadow-[var(--shadow-sm)]">
            <span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" /> LIVE
          </div>
          <div className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-bold tabular-nums backdrop-blur">
            <Users className="h-2.5 w-2.5" />{viewerCounts[s.id] || 0}
          </div>
          {showTier(s, promotionNow) !== "organic" && <PromoCountdown endsAt={showTier(s, promotionNow) === "paid" ? s.promotion_active_until : s.free_promotion_until} prefix={showTier(s, promotionNow) === "paid" ? tx("Paid boost") : tx("Free boost")} className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2 py-1" />}
          {s.ends_at && (
            <div className="absolute bottom-2 right-2 rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-bold tabular-nums backdrop-blur">
              <StreamCountdown endsAt={s.ends_at} />
            </div>
          )}
        </div>
        <div className="space-y-1.5 p-3">
          <p className="line-clamp-1 text-sm font-bold">{s.title}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <SellerBadge sellerId={s.seller_id} linkable={false} />
            <InternationalBadge enabled={s.ships_internationally} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {s.category && <span className="rounded-full bg-muted px-2 py-0.5 font-semibold">{categoryEmoji(s.category)} {categoryLabel(s.category)}</span>}
            {Number(s.current_bid) > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-bold text-primary"><Gavel className="h-3 w-3" />${Number(s.current_bid).toFixed(0)}</span>}
          </div>
          {Array.isArray(s.tcg_tags) && s.tcg_tags.length > 0 && (
            <p className="line-clamp-1 text-[10px] text-muted-foreground">
              {chosenCategories(s.tcg_tags).slice(0, 3).map((c) => `${c.emoji} ${c.label}`).join(" · ")}
            </p>
          )}
          <span className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary text-sm font-bold text-primary-foreground"><Play className="h-3.5 w-3.5" />Watch Live</span>
        </div>
      </Link>
      <button
        onClick={() => setShareTarget(s)}
        className="mt-1.5 inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-[11px] font-bold text-muted-foreground ring-1 ring-border/60 transition hover:bg-card hover:text-foreground"
        aria-label="Share live"
      >
        <Share2 className="h-3 w-3" /> Share
      </button>
    </div>
  );
  const showCard = (sh: Show) => (
    <div key={sh.id} className="pb-panel flex min-w-0 flex-col overflow-hidden">
      <div className="relative aspect-video bg-muted">
        {sh.thumbnail_url ? <img src={sh.thumbnail_url} loading="lazy" className="h-full w-full object-cover" alt="" /> : <div className="flex h-full w-full items-center justify-center bg-linear-to-br from-highlight/25 via-card to-primary/15"><Calendar className="h-8 w-8 text-highlight" /></div>}
        <time dateTime={sh.scheduled_for} className="absolute left-2 top-2 rounded-full bg-background/85 px-2.5 py-1 text-[11px] font-bold backdrop-blur">
          {new Date(sh.scheduled_for).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
        </time>
        <span className="absolute right-2 top-2 rounded-full bg-primary/90 px-2 py-0.5 text-[10px] font-bold text-primary-foreground">in {fmtCountdown(sh.scheduled_for)}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <p className="line-clamp-1 text-sm font-bold">{sh.title}</p>
          {user?.id === sh.seller_id && (
            <button aria-label="Cancel this show" onClick={() => deleteShow(sh.id)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
          )}
        </div>
        <SellerBadge sellerId={sh.seller_id} username={sh.seller_username} linkable={true} />
        {sh.category && <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">{categoryEmoji(sh.category)} {categoryLabel(sh.category) || sh.category}</span>}
        {sh.description && <p className="line-clamp-2 text-xs text-muted-foreground">{sh.description}</p>}
        <div className="mt-auto pt-2"><BookmarkButton showId={sh.id} /></div>
      </div>
    </div>
  );
  const goLiveCard = (
    <aside className="pb-panel flex flex-col gap-3 border-primary/40 bg-linear-to-br from-primary/12 via-card to-card p-5">
      <p className="flex items-center gap-2 text-lg font-black"><Zap className="h-5 w-5 text-highlight" />Go Live &amp; Sell</p>
      <ul className="space-y-2 text-sm">
        {["Run Live Auctions with real-time bidding", "Hang out on Flex Live — no sales", "Chat and connect with buyers", "Schedule shows so followers get reminders"].map((line) => (
          <li key={line} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2"><Check className="mt-0.5 h-4 w-4 text-primary" /><span>{line}</span></li>
        ))}
      </ul>
      <Button asChild className="mt-auto min-h-11 shadow-[var(--shadow-primary)]">
        {user ? <Link to="/sell"><Radio className="mr-1.5 h-4 w-4" />Start a Live Show</Link> : <Link to="/auth" search={{ returnTo: "/live" }}>Sign in to go live</Link>}
      </Button>
    </aside>
  );

  return (
    <AppShell>
      <KoRequestDialog open={koRequestOpen} onClose={() => setKoRequestOpen(false)} memberId={user?.id} />
      <div className="mx-auto w-full max-w-7xl space-y-5 px-3 py-4 sm:px-4 lg:py-6">
        <PageHero icon={Radio} tone="live" title="Discover Live" subtitle="Watch, shop, bid and connect in real time."
          actions={<>
            <WatchTutorial routePath="/live" label="Watch tutorial" />
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setKoRequestOpen(true)}>What is K.O.? / Request</Button>
            {user && (
              <button onClick={() => setComposeOpen(true)} className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-[var(--shadow-primary)] transition active:scale-[0.98] lg:min-h-9">
                <Plus className="h-3.5 w-3.5" /> Schedule
              </button>
            )}
          </>}
          stats={<>
            <HeroStat icon={Radio} value={liveLoading || liveError ? null : streams.length} label="Live Now" />
            <HeroStat icon={Calendar} value={shows.length} label="Upcoming" />
            {user && <HeroStat icon={UserCheck} value={followingIds?.length} label="Following" />}
          </>} />

        <div role="tablist" aria-label="Live views" className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          {([
            { v: "live", label: "Live Now", icon: Radio },
            { v: "scheduled", label: "Scheduled", icon: Calendar },
            { v: "following", label: "Following", icon: UserCheck },
            { v: "popular", label: "Popular", icon: Flame },
          ] as const).map((t) => (
            <button key={t.v} role="tab" aria-selected={tab === t.v} disabled={t.v === "following" && !user} onClick={() => setTab(t.v)} className="pb-chip"><t.icon className="h-4 w-4" />{t.label}</button>
          ))}
        </div>

        {/* Under the view tabs and above the filters (owner placement): find a category or start a show. */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" data-testid="live-actions">
          <Button variant="outline" className="min-h-11 rounded-full" onClick={() => { setTab("live"); requestAnimationFrame(() => document.getElementById("live-categories")?.scrollIntoView({ behavior: "smooth", block: "start" })); }}><Layers className="mr-1.5 h-4 w-4" />Explore Live Categories</Button>
          <Button asChild className="min-h-11 rounded-full shadow-[var(--shadow-primary)]">
            {user ? <Link to="/sell"><Radio className="mr-1.5 h-4 w-4" />Go Live</Link> : <Link to="/auth" search={{ returnTo: "/live" }}><Radio className="mr-1.5 h-4 w-4" />Sign in to go live</Link>}
          </Button>
        </div>

        {tab !== "scheduled" && (
          <>
            <div className="pb-panel grid gap-2 p-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,4fr)] lg:items-center" aria-label="Live filters">
              <div className="grid min-w-0 gap-2 sm:grid-cols-3">
                <select
                  aria-label="Live category"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  className={selectClass(catFilter !== "all")}
                >
                  <option value="all">All Categories</option>
                  {LISTING_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.emoji} {c.label}</option>
                  ))}
                </select>
                <select
                  aria-label="Stream type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className={selectClass(typeFilter !== "all")}
                >
                  <option value="all">All Types</option>
                  {STREAM_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>{s.emoji} {s.label}</option>
                  ))}
                </select>
                <select
                  aria-label="Trading card game"
                  value={tcgFilter}
                  onChange={(e) => setTcgFilter(e.target.value)}
                  className={selectClass(tcgFilter !== "all")}
                >
                  <option value="all">All TCGs</option>
                  {TCG_TAGS.map((t) => (
                    <option key={t.value} value={t.value}>{t.emoji} {t.label}</option>
                  ))}
                </select>
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label="Audience size">
                {([
                  { v: "any", label: "Any Size" },
                  { v: "intimate", label: "Cozy ≤10" },
                  { v: "warm", label: "Warm 11–50" },
                  { v: "hot", label: "Packed 50+" },
                ] as { v: ViewerBucket; label: string }[]).map((b) => (
                  <button key={b.v} aria-pressed={viewerBucket === b.v} onClick={() => setViewerBucket(b.v)} className="pb-chip flex-1 justify-center">
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              {liveLoading ? <EmptyPanel role="status" icon={Radio} tone="live">Checking live shows…</EmptyPanel>
                : liveError ? <EmptyPanel role="alert" tone="error" icon={Radio} title="Live shows are unavailable right now" actions={<Button variant="outline" size="sm" onClick={() => void load()}>Retry</Button>} />
                : !featured ? (
                  <div className="pb-hero flex flex-col items-center justify-center gap-2 px-5 py-8 text-center">
                    <Radio className="h-9 w-9 text-highlight" />
                    <p className="text-lg font-black">
                      {streams.length === 0 ? "No one is live right now" : tab === "following" ? "No one you follow is live right now" : "No streams match these filters"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {streams.length === 0 ? "Be the first to go live and grab the spotlight!" : tab === "following" ? "Follow sellers to see their shows here." : "Try widening your picks."}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                      {streams.length === 0 && (!user ? (
                        <Button asChild className="min-h-11"><Link to="/auth" search={{ returnTo: "/live" }}>Sign in to go live</Link></Button>
                      ) : (
                        <Button asChild className="min-h-11 shadow-[var(--shadow-primary)]"><Link to="/sell"><Radio className="mr-1.5 h-4 w-4" />Go Live now</Link></Button>
                      ))}
                      <Button variant="outline" className="min-h-11" onClick={() => setTab("scheduled")}><Calendar className="mr-1.5 h-4 w-4" />Upcoming shows</Button>
                    </div>
                  </div>
                ) : (
                  <Link to="/live/$id" params={{ id: featured.id }} className="pb-hero group grid min-w-0 gap-4 p-3 sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] sm:items-center sm:p-4" aria-label={`Featured live show: ${featured.title}`}>
                    <div className="relative aspect-video overflow-hidden rounded-xl bg-muted ring-1 ring-highlight/50">
                      <LiveShowCover sellerId={featured.seller_id} cover={featured.thumbnail_url} title={featured.title} hlsUrl={(featured as { cf_playback_hls?: string | null }).cf_playback_hls} preview eager />
                      <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-live px-2 py-1 text-xs font-bold text-live-foreground"><span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" />LIVE</span>
                      {showTier(featured, promotionNow) !== "organic" && <PromoCountdown endsAt={showTier(featured, promotionNow) === "paid" ? featured.promotion_active_until : featured.free_promotion_until} prefix={showTier(featured, promotionNow) === "paid" ? tx("Paid boost") : tx("Free boost")} className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2 py-1" />}
                    </div>
                    <div className="min-w-0 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-highlight">Featured stream</p>
                      <p className="line-clamp-2 text-xl font-black leading-tight sm:text-2xl">{featured.title}</p>
                      <SellerBadge sellerId={featured.seller_id} linkable={false} />
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <span className="inline-flex items-center gap-1.5 font-bold text-primary"><Users className="h-4 w-4" />{viewerCounts[featured.id] || 0} watching</span>
                        {featured.category && <span>{categoryEmoji(featured.category)} {categoryLabel(featured.category)}</span>}
                        {Number(featured.current_bid) > 0 && <span className="inline-flex items-center gap-1.5"><Gavel className="h-4 w-4" />Current bid ${Number(featured.current_bid).toFixed(0)}</span>}
                      </div>
                      <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground shadow-[var(--shadow-primary)]">Watch Live Now <Play className="h-4 w-4" /></span>
                    </div>
                  </Link>
                )}
              {goLiveCard}
            </div>

            {shownStreams.length > 1 && (
              <section aria-label="Live streams">
                <SectionHeading icon={Radio} tone="live" title={tab === "popular" ? "Most watched right now" : tab === "following" ? "From sellers you follow" : "More live shows"} subtitle={`${shownStreams.length} streaming`} />
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 lg:gap-4">
                  {shownStreams.slice(1).map(streamCard)}
                </div>
                <p className="mt-3 text-center text-[11px] text-muted-foreground">Tip: inside a stream, swipe left or right to jump to the next live show.</p>
              </section>
            )}

            <div className="grid gap-6 xl:grid-cols-2">
              <section aria-label="Upcoming shows" className="min-w-0">
                <SectionHeading icon={Calendar} tone="highlight" title="Upcoming Shows" subtitle="Scheduled live streams from sellers" action={shownShows.length > 0 ? <button onClick={() => setTab("scheduled")} className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline lg:min-h-0">See All →</button> : undefined} />
                {shownShows.length === 0 ? <EmptyPanel compact icon={Calendar} tone="highlight" title="No shows scheduled yet">{user ? "Schedule one so your followers get a reminder." : "Check back soon."}</EmptyPanel> : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-3">{shownShows.slice(0, 3).map(showCard)}</div>
                )}
              </section>
              <section id="live-categories" aria-label="Explore live categories" className="min-w-0 scroll-mt-4">
                <SectionHeading icon={Layers} title="Explore Live Categories" subtitle="Find live streams by what you collect" />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {LISTING_CATEGORIES.slice(0, 7).map((c) => {
                    const n = liveByCategory.get(c.value) ?? 0;
                    return (
                      <button key={c.value} aria-pressed={catFilter === c.value} onClick={() => { setCatFilter(c.value); setTab("live"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                        className={`pb-card flex min-h-24 flex-col items-center justify-center gap-1 p-3 text-center ${catFilter === c.value ? "border-primary/70" : ""}`}>
                        <span aria-hidden="true" className="text-2xl">{c.emoji}</span>
                        <span className="line-clamp-1 text-xs font-bold">{c.label}</span>
                        <span className={`text-[10px] font-semibold ${n > 0 ? "text-live" : "text-muted-foreground"}`}>{n > 0 ? `${n} live` : "None live"}</span>
                      </button>
                    );
                  })}
                  <button aria-pressed={catFilter === "all"} onClick={() => { setCatFilter("all"); setTab("live"); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="pb-card flex min-h-24 flex-col items-center justify-center gap-1 p-3 text-center">
                    <LayoutGrid className="h-6 w-6 text-primary" />
                    <span className="text-xs font-bold">All Categories</span>
                  </button>
                </div>
              </section>
            </div>
          </>
        )}

        {tab === "scheduled" && (
          <section aria-label="Scheduled shows">
            <SectionHeading icon={Calendar} tone="highlight" title="Scheduled Shows" subtitle="Start times are shown in your local time" />
            {shownShows.length === 0 ? <EmptyPanel compact icon={Calendar} tone="highlight" title="No upcoming shows">{user ? "Tap Schedule to plan one." : "Check back soon."}</EmptyPanel> : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 lg:gap-4">{shownShows.map(showCard)}</div>
            )}
          </section>
        )}
      </div>

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => setComposeOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-2 pb-panel p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold">Schedule a show</p>
              <button onClick={() => setComposeOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none" />
            <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)" rows={2} className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none" />
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none">
              <option value="">Pick a category…</option>
              {LISTING_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.emoji} {c.label}</option>)}
            </select>
            <input value={form.thumbnail_url} onChange={(e) => setForm({ ...form, thumbnail_url: e.target.value })} placeholder="Thumbnail URL (optional)" className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none" />
            <div className="flex gap-2">
              <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="flex-1 rounded-lg bg-input px-3 py-2 text-sm outline-none" />
              <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="flex-1 rounded-lg bg-input px-3 py-2 text-sm outline-none" />
            </div>

            <label className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
              <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
              <span className="font-semibold">Repeat weekly</span>
              <span className="text-muted-foreground">(uses the time above)</span>
            </label>
            {recurring && (
              <div className="space-y-2 rounded-lg bg-muted/30 p-2">
                <p className="text-[11px] text-muted-foreground">Days of the week</p>
                <div className="flex flex-wrap gap-1">
                  {WEEKDAYS.map((d, i) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDays((cur) => cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i])}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${days.includes(i) ? "bg-primary text-primary-foreground" : "bg-card"}`}
                    >{d}</button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span>For</span>
                  <input type="number" min={1} max={12} value={weeks} onChange={(e) => setWeeks(e.target.value)} className="w-16 rounded-lg bg-input px-2 py-1 text-xs outline-none" />
                  <span>weeks</span>
                </div>
                <p className="text-[10px] text-muted-foreground">Tip: leave days empty to repeat on the same weekday as the start date.</p>
              </div>
            )}
            <button onClick={createShow} className="w-full rounded-lg bg-primary py-2 text-sm font-bold text-primary-foreground">
              {recurring ? "Schedule recurring shows" : "Schedule"}
            </button>
          </div>
        </div>
      )}

      <ShareLiveModal
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        streamId={shareTarget?.id || ""}
        title={shareTarget?.title || ""}
        thumbnailUrl={shareTarget?.thumbnail_url}
        isLive={true}
      />
    </AppShell>
  );
}
