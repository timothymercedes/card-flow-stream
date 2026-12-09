import { useHidePost } from "@/hooks/useHidePost";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { Clapperboard, Compass, Flame, Hash, LayoutGrid, Search, SlidersHorizontal, Sparkles, UserCheck, Video, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel } from "@/components/PageKit";
import { ReelPlayer, type PlayerReel } from "@/components/reels/ReelPlayer";
import { ReelInterestsDialog, useReelInterests } from "@/components/reels/ReelInterests";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { loadReelPosts } from "@/lib/feedProfilePosts.functions";
import { exploreFeed, followingFeed, forYouFeed, mergeReelPages, reelsFromPosts, reelsInTopic, searchReels, trendingTopics } from "@/lib/reels";
import { OTHER_CATEGORY, REEL_CATEGORY_GROUPS, reelCategory, reelCategoryLabel } from "@/lib/reelCategories";

const TABS = [
  { key: "foryou", label: "For You", icon: Sparkles },
  { key: "following", label: "Following", icon: UserCheck },
  { key: "explore", label: "Explore", icon: Compass },
  { key: "categories", label: "Categories", icon: LayoutGrid },
  { key: "search", label: "Search", icon: Search },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export const Route = createFileRoute("/reels")({
  validateSearch: zodValidator(z.object({ tab: z.string().optional(), topic: z.string().optional(), q: z.string().optional(), reel: z.string().max(120).optional() })),
  component: ReelsPage,
  head: () => ({ meta: [
    { title: "Reels — PullBid Live" },
    { name: "description", content: "Short videos from the PullBid Live community on every topic: comedy, music, sports, news, faith, business, collecting and more." },
    { property: "og:title", content: "Reels — PullBid Live" },
    { property: "og:description", content: "Short videos from the PullBid Live community, on every topic." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});

/** Sizes the page to the space between the top of the content and the phone's bottom bar, on any screen. */
function useFillViewport() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const started = Date.now(); let target = 0;
    const set = () => {
      const nav = document.querySelector<HTMLElement>("[data-bottom-nav]");
      const phone = !!nav && getComputedStyle(nav).display !== "none";
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Phones: the reels take the whole screen above the bottom bar once the top bar is scrolled away.
      el.style.height = `${Math.max(420, Math.round(phone ? window.innerHeight - nav.getBoundingClientRect().height - 4 : window.innerHeight - top - 16))}px`;
      // Open with the video in view (the top bar and Back are one swipe up). Only while the page is still
      // settling and the member has not scrolled somewhere else themselves.
      if (phone && Date.now() - started < 2000 && Math.abs(window.scrollY - target) < 4) { target = Math.max(0, Math.round(top - 4)); window.scrollTo({ top: target }); }
    };
    set();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    observer?.observe(document.body);
    window.addEventListener("resize", set);
    return () => { observer?.disconnect(); window.removeEventListener("resize", set); };
  }, []);
  return ref;
}

const topicLabel = (topic: string) => (topic.startsWith("#") ? topic : reelCategoryLabel(topic));
/** The same order for one member for a whole day, so "new for you" reels do not reshuffle while watching. */
function daySeed(userId: string | undefined) {
  const text = `${userId ?? "guest"}:${new Date().toISOString().slice(0, 10)}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function ReelsPage() {
  const { user, profile, loading } = useAuth();
  // The same private hide list as the Community Feed: a Reel hidden here is hidden there too.
  const { preferences, isHidden, setHidden } = useHidePost();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: TabKey = TABS.some((t) => t.key === search.tab) ? (search.tab as TabKey) : "foryou";
  const topic = tab === "categories" ? (search.topic ?? "").slice(0, 60) : "";
  const q = tab === "search" ? (search.q ?? "").slice(0, 80) : "";
  const go = (next: { tab: TabKey; topic?: string; q?: string }) => void navigate({ to: ".", search: { tab: next.tab, ...(next.topic ? { topic: next.topic } : {}), ...(next.q ? { q: next.q } : {}) }, replace: true });

  const frame = useFillViewport();
  const fetchPage = useServerFn(loadReelPosts);
  const query = useInfiniteQuery({
    // Waits until the session is known, so a signed-in member's reels are not fetched once as a visitor first.
    queryKey: ["reel-posts", user?.id ?? "guest"], enabled: !loading, staleTime: 30_000, initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => fetchPage({ data: { before: pageParam } }),
    getNextPageParam: (last) => last.nextBefore,
  });
  const all = useMemo(() => mergeReelPages((query.data?.pages ?? []).map((p) => reelsFromPosts(p.posts))), [query.data]);
  // A Reel the member just published or deleted shows up (or goes away) without a reload.
  const refetchReels = query.refetch;
  useEffect(() => { const changed = () => void refetchReels(); window.addEventListener("pb:reels-changed", changed); return () => window.removeEventListener("pb:reels-changed", changed); }, [refetchReels]);
  const following = useQuery({ queryKey: ["feed-following", user?.id], enabled: !!user, staleTime: 60_000, queryFn: async () => {
    const result = await supabase.from("follows").select("followee_id").eq("follower_id", user?.id ?? "").limit(1000);
    if (result.error) throw new Error("Following list unavailable.");
    return (result.data ?? []).map((row) => row.followee_id);
  } });
  const { interests, save } = useReelInterests(user?.id);
  const [interestsOpen, setInterestsOpen] = useState(false);
  // The feed takes new choices when the picker closes, so it does not reshuffle behind it with every tap.
  const [applied, setApplied] = useState<string[]>([]);
  useEffect(() => { if (!interestsOpen) setApplied(interests); }, [interests, interestsOpen]);
  const [text, setText] = useState(q);
  useEffect(() => { setText(q); }, [q]);
  useEffect(() => {
    if (tab !== "search" || text.trim() === q) return;
    const timer = setTimeout(() => go({ tab: "search", q: text.trim() }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, tab]);

  // Reels watched in this visit. The order only changes when the member changes tab, never while watching.
  const watched = useRef(new Set<string>());
  const view = `${tab}|${topic}|${q}|${applied.join(",")}`;
  const seen = useMemo(() => new Set(watched.current), [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const seed = useMemo(() => daySeed(user?.id), [user?.id]);
  const followIds = following.data ?? [];
  const ordered: PlayerReel[] = useMemo(() => {
    // Hidden Reels stay out of every browsing tab; an intentional search still finds them, and a member's own are never hidden.
    const eligible = all.filter(r => (r.mine || !isHidden(r.postId)) && discoveryAllowed(preferences, r.caption, [], tab === "search" || (tab === "categories" && !!topic)));
    if (tab === "foryou") return forYouFeed(eligible, { interests: preferences.enabled ? applied : [], following: followIds, seen, seed });
    if (tab === "following") return followingFeed(eligible, followIds);
    if (tab === "explore") return exploreFeed(eligible, followIds, seen);
    if (tab === "categories") return topic ? reelsInTopic(eligible, topic) : [];
    return searchReels(all, q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, tab, topic, q, applied, following.data, seen, seed, preferences]);
  // A Reel opened from elsewhere (Home, a shared link) plays first; the rest of the feed follows in its usual order.
  const list: PlayerReel[] = useMemo(() => {
    const wanted = search.reel ? all.find((r) => r.id === search.reel) : undefined;
    return wanted ? [wanted, ...ordered.filter((r) => r.id !== wanted.id)] : ordered;
  }, [ordered, all, search.reel]);
  const trending = useMemo(() => trendingTopics(all.filter(r => discoveryAllowed(preferences, r.caption))), [all, preferences]);
  const more = () => { if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage(); };
  const loadMore = query.hasNextPage ? <button type="button" disabled={query.isFetchingNextPage} onClick={more} className="mx-auto mt-3 block min-h-11 rounded-full bg-muted px-5 text-sm font-bold">{query.isFetchingNextPage ? "Loading…" : "Load more reels"}</button> : null;

  const addReel = profile?.username
    ? <Link to="/reels/new" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-black text-primary-foreground"><Video className="h-4 w-4" />Add Reel</Link>
    : <Link to="/auth" search={{ returnTo: "/reels/new" }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Sign in to post</Link>;
  const signIn = <Link to="/auth" search={{ returnTo: "/reels" }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Sign in</Link>;
  const chip = (on: boolean) => `min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`;

  const empty = (() => {
    if (query.isPending) return <EmptyPanel role="status" compact>Loading reels…</EmptyPanel>;
    if (query.isError) return <EmptyPanel role="alert" tone="error" title="Reels couldn't load" actions={<button type="button" onClick={() => void query.refetch()} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Try again</button>} />;
    if (tab === "following" && !user) return <EmptyPanel icon={UserCheck} title="Sign in to see creators you follow" actions={signIn} />;
    if (list.length) return null;
    if (tab === "search") return q ? <EmptyPanel icon={Search} compact title={`No reels match "${q}"`}>Try a creator's name, a word from the caption, a #hashtag or a category.{loadMore}</EmptyPanel> : <EmptyPanel icon={Search} compact title="Search Reels">Search by creator, caption, #hashtag or category.</EmptyPanel>;
    if (tab === "categories" && topic) return <EmptyPanel icon={Hash} compact title={`No reels in ${topicLabel(topic)} yet`}>Reels join a category through a hashtag in their caption.{loadMore}</EmptyPanel>;
    if (tab === "following") return <EmptyPanel icon={UserCheck} title="Nothing from people you follow yet" actions={<button type="button" onClick={() => go({ tab: "explore" })} className="min-h-11 rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Explore creators</button>}>Follow creators and their reels appear here.</EmptyPanel>;
    return <EmptyPanel icon={Clapperboard} tone="highlight" title="No reels yet" actions={addReel}>Reels are short videos from members on any topic: comedy, music, sports, news, faith, business, collecting and more.</EmptyPanel>;
  })();

  return (
    <AppShell>
      <div ref={frame} className="mx-auto flex h-[calc(100dvh-14rem)] min-h-[420px] w-full max-w-6xl flex-col px-0 sm:px-4 lg:h-[calc(100dvh-8rem)]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-4 py-2 sm:px-0">
          <h1 className="flex min-w-0 items-center gap-2 text-xl font-black tracking-tight"><Clapperboard className="h-5 w-5 shrink-0 text-highlight" /><span className="truncate">Reels</span></h1>
          <button type="button" onClick={() => setInterestsOpen(true)} aria-label={`Your interests${interests.length ? `, ${interests.length} chosen` : ""}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-muted px-4 text-xs font-bold"><SlidersHorizontal className="h-4 w-4" /><span className="hidden sm:inline">Interests</span>{interests.length > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{interests.length}</span>}</button>
          {addReel}
        </div>
        <div role="tablist" aria-label="Reels sections" className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2 sm:px-0">
          {TABS.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => go({ tab: t.key })} className={`inline-flex items-center gap-1.5 ${chip(tab === t.key)}`}><t.icon className="h-3.5 w-3.5" />{t.label}</button>)}
        </div>
        {trending.length > 0 && (
          <div aria-label="Trending topics" className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 pb-2 sm:px-0 lg:hidden">
            <span className="flex shrink-0 items-center gap-1 text-[11px] font-black uppercase text-muted-foreground"><Flame className="h-3.5 w-3.5 text-live" />Trending</span>
            {trending.map((t) => <button key={t.tag} type="button" onClick={() => go({ tab: "categories", topic: `#${t.tag}` })} className={chip(topic === `#${t.tag}`)}>#{t.tag}</button>)}
          </div>
        )}
        {tab === "search" && (
          <label className="mx-4 mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-full bg-input px-4 sm:mx-0">
            <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="Search creators, captions, #hashtags, categories" aria-label="Search reels" className="min-h-11 min-w-0 bg-transparent text-base outline-hidden sm:text-sm" />
            {text && <button type="button" aria-label="Clear search" onClick={() => setText("")} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>}
          </label>
        )}
        {tab === "categories" && topic && (
          <div className="mx-4 mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:mx-0">
            <p className="truncate text-sm font-bold">{topicLabel(topic)} <span className="font-normal text-muted-foreground">· {list.length} {list.length === 1 ? "reel" : "reels"}</span></p>
            <button type="button" onClick={() => go({ tab: "categories" })} className="min-h-11 rounded-full bg-muted px-4 text-xs font-bold">All categories</button>
          </div>
        )}
        {tab === "search" && q && list.length > 0 && <p role="status" className="mx-4 mb-2 text-xs text-muted-foreground sm:mx-0">{list.length} {list.length === 1 ? "reel" : "reels"} for "{q}"</p>}

        <div className="flex min-h-0 flex-1 gap-4">
          {tab === "categories" && !topic && !query.isPending && !query.isError ? (
            <div data-testid="reel-categories" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-0">
              {[...REEL_CATEGORY_GROUPS, { key: "other", label: "Other", categories: [OTHER_CATEGORY] }].map((group) => (
                <section key={group.key} aria-label={group.label} className="pb-panel p-4">
                  <h2 className="mb-2 text-sm font-black">{group.label}</h2>
                  <div className="flex flex-wrap gap-2">
                    {group.categories.map((c) => { const n = reelsInTopic(all, c.key).length; return <button key={c.key} type="button" onClick={() => go({ tab: "categories", topic: c.key })} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-muted px-4 text-xs font-bold hover:text-primary">{c.label}<span className="tabular-nums text-muted-foreground">{n}</span></button>; })}
                  </div>
                </section>
              ))}
              {loadMore}
            </div>
          ) : empty ? <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-0">{empty}</div>
            : <ReelPlayer key={view} reels={list} viewer={user?.id} onWatched={(id) => watched.current.add(id)} onNearEnd={more} onHide={user ? (r) => setHidden(r.postId, true) : undefined} />}
          <aside className="hidden w-64 shrink-0 space-y-3 overflow-y-auto pb-4 lg:block">
            <section aria-label="Trending topics" className="pb-panel p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-black"><Flame className="h-4 w-4 text-live" />Trending topics</h2>
              {trending.length ? <ul className="space-y-1">{trending.map((t) => <li key={t.tag}><button type="button" onClick={() => go({ tab: "categories", topic: `#${t.tag}` })} className="grid min-h-9 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-muted"><span className="truncate font-bold text-primary">#{t.tag}</span><span className="text-xs tabular-nums text-muted-foreground">{t.reels}</span></button></li>)}</ul>
                : <p className="text-xs text-muted-foreground">Topics appear here as members post reels with hashtags.</p>}
            </section>
            <section aria-label="Your interests" className="pb-panel p-4">
              <h2 className="mb-2 text-sm font-black">Your interests</h2>
              {interests.length ? <div className="flex flex-wrap gap-1.5">{interests.slice(0, 12).map((k) => <span key={k} className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold">{reelCategory(k)?.label ?? k}</span>)}{interests.length > 12 && <span className="px-1 text-[11px] text-muted-foreground">+{interests.length - 12}</span>}</div>
                : <p className="text-xs text-muted-foreground">Pick topics to shape For You. Optional, and only you can see them.</p>}
              <button type="button" onClick={() => setInterestsOpen(true)} className="mt-3 min-h-9 rounded-full bg-muted px-4 text-xs font-bold">{interests.length ? "Change interests" : "Choose interests"}</button>
            </section>
          </aside>
        </div>
      </div>
      {interestsOpen && <ReelInterestsDialog interests={interests} onChange={save} onClose={() => setInterestsOpen(false)} />}
    </AppShell>
  );
}
