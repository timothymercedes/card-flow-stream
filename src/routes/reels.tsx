import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clapperboard, Loader2, MessageCircle, Pause, Play, Share2, Video, Volume2, VolumeX, X, ChevronUp, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel } from "@/components/PageKit";
import { FollowButton } from "@/components/FollowButton";
import { SocialEngagement } from "@/components/SocialEngagement";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { loadFeedProfilePosts } from "@/lib/feedProfilePosts.functions";
import { captionParts, customReelTopics, reelsFromPosts, reelsInTopic, REEL_CATEGORIES, type Reel } from "@/lib/reels";

export const Route = createFileRoute("/reels")({
  component: ReelsPage,
  head: () => ({ meta: [
    { title: "Reels — PullBid Live" },
    { name: "description", content: "Short collector videos from the PullBid Live community: pulls, hauls, grails and show highlights." },
    { property: "og:title", content: "Reels — PullBid Live" },
    { property: "og:description", content: "Short collector videos from the PullBid Live community." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});

/** Loads the video through the same permission check as the feed, only when the reel is close to the screen. */
function useReelVideo(mediaId: string, viewer: string | undefined, near: boolean) {
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!near) return;
    let blob: string | null = null, cancelled = false;
    // Swiping past a reel stops its download instead of letting it finish unseen.
    const controller = new AbortController();
    setState({});
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/personal-media/${mediaId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error("unavailable");
        const bytes = await res.blob();
        if (cancelled) return;
        blob = URL.createObjectURL(bytes); setState({ url: blob });
      } catch { if (!cancelled) setState({ failed: true }); }
    })();
    return () => { cancelled = true; controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [mediaId, viewer, near, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

function ReelCard({ reel, active, near, muted, onMute, onComments, viewer }: { reel: Reel; active: boolean; near: boolean; muted: boolean; onMute: () => void; onComments: () => void; viewer: string | undefined }) {
  const video = useRef<HTMLVideoElement>(null);
  const media = useReelVideo(reel.mediaId, viewer, near);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  useEffect(() => {
    const v = video.current; if (!v) return;
    if (active && !paused) v.play().catch(() => setPaused(true)); else v.pause();
    if (!active) v.currentTime = 0;
  }, [active, paused, media.url]);
  async function share() {
    const link = `${window.location.origin}/reels#${reel.postId}`;
    try {
      if (navigator.share) await navigator.share({ title: `Reel by @${reel.username}`, url: link });
      else { await navigator.clipboard.writeText(link); toast.success("Link copied"); }
    } catch { /* closed the share sheet */ }
  }
  const rail = "flex min-h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-full bg-background/60 text-[10px] font-bold text-foreground backdrop-blur";
  return (
    <article id={reel.postId} data-reel={reel.id} aria-label={`Reel by @${reel.username}`} className="relative flex h-full w-full snap-start snap-always items-center justify-center [container-type:size]">
      <div className="relative overflow-hidden bg-background sm:rounded-2xl sm:ring-1 sm:ring-border" style={{ width: "min(100cqw, calc(100cqh * 9 / 16))", height: "100cqh" }}>
        {media.url ? (
          <video ref={video} src={media.url} loop playsInline muted={muted} preload="metadata" className="h-full w-full object-contain" aria-label={`Video by @${reel.username}`}
            onClick={() => setPaused((p) => !p)} onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }} />
        ) : media.failed ? (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"><p className="text-sm font-bold">This video couldn't load.</p><button type="button" onClick={media.retry} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Try again</button></div>
        ) : <div role="status" aria-label="Loading video" className="flex h-full items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}
        {media.url && paused && <button type="button" aria-label="Play" onClick={() => setPaused(false)} className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background/60 backdrop-blur"><Play className="h-7 w-7" /></button>}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-background/90 via-background/40 to-transparent p-4 pr-20 pt-16">
          <div className="pointer-events-auto flex items-center gap-2">
            <Link to="/@{$username}" params={{ username: reel.username }} className="min-w-0 truncate text-sm font-black hover:underline">@{reel.username}</Link>
            {!reel.mine && <FollowButton userId={reel.userId} />}
          </div>
          {reel.caption && <p className="pointer-events-auto mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-sm">{captionParts(reel.caption).map((p, i) => p.tag ? <Link key={i} to="/feed" search={{ q: `#${p.tag}` }} className="font-bold text-primary hover:underline">{p.text}</Link> : <span key={i}>{p.text}</span>)}</p>}
        </div>
        <div className="absolute bottom-6 right-2 flex flex-col items-center gap-2">
          {media.url && <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={() => setPaused((p) => !p)} className={rail}>{paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}</button>}
          <button type="button" aria-label={muted ? "Turn sound on" : "Mute"} onClick={onMute} className={rail}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
          <button type="button" aria-label="Likes and comments" onClick={onComments} className={rail}><MessageCircle className="h-5 w-5" /></button>
          <button type="button" aria-label="Share" onClick={() => void share()} className={rail}><Share2 className="h-5 w-5" /></button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-foreground/15" aria-hidden="true"><div className="h-full bg-primary" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      </div>
    </article>
  );
}

function ReelsPage() {
  const { user, profile } = useAuth();
  const fetchPosts = useServerFn(loadFeedProfilePosts);
  const query = useQuery({ queryKey: ["feed-profile-posts", user?.id ?? "guest"], queryFn: () => fetchPosts(), staleTime: 30_000 });
  const allReels = reelsFromPosts(query.data?.posts ?? []);
  const [topic, setTopic] = useState("all");
  const reels = reelsInTopic(allReels, topic);
  const topics = [{ key: "all", label: "All" }, ...REEL_CATEGORIES.map((c) => ({ key: c.key as string, label: c.label as string })), { key: "other", label: "Other" }, ...customReelTopics(allReels).map((t) => ({ key: `#${t}`, label: `#${t}` }))];
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [comments, setComments] = useState<Reel | null>(null);

  useEffect(() => {
    const root = scroller.current; if (!root || !reels.length) return;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { const i = reels.findIndex((r) => r.id === (e.target as HTMLElement).dataset["reel"]); if (i >= 0) setIndex(i); }
    }, { root, threshold: 0.6 });
    root.querySelectorAll("[data-reel]").forEach((el) => seen.observe(el));
    return () => seen.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reels.map((r) => r.id).join(",")]);
  function go(d: 1 | -1) {
    const root = scroller.current; if (!root) return;
    root.scrollBy({ top: d * root.clientHeight, behavior: "smooth" });
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (comments || /INPUT|TEXTAREA/.test((document.activeElement?.tagName ?? ""))) return;
      if (e.key === "ArrowDown") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp") { e.preventDefault(); go(-1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const postLink = profile?.username
    ? <Link to="/@{$username}" params={{ username: profile.username }} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-black text-primary-foreground"><Video className="h-4 w-4" />Post a video</Link>
    : <Link to="/auth" search={{ returnTo: "/reels" }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground">Sign in to post</Link>;

  return (
    <AppShell>
      <div className="mx-auto flex h-[calc(100dvh-9.5rem)] min-h-[420px] w-full max-w-5xl flex-col px-0 sm:px-4 lg:h-[calc(100dvh-6rem)]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 sm:px-0">
          <h1 className="flex min-w-0 items-center gap-2 text-xl font-black tracking-tight"><Clapperboard className="h-5 w-5 shrink-0 text-highlight" /><span className="truncate">Reels</span></h1>
          {allReels.length > 0 && postLink}
        </div>
        {allReels.length > 0 && <div role="tablist" aria-label="Reel topics" className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2 sm:px-0">
          {topics.map((t) => <button key={t.key} type="button" role="tab" aria-selected={topic === t.key} onClick={() => { setTopic(t.key); setIndex(0); scroller.current?.scrollTo({ top: 0 }); }} className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-bold ${topic === t.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{t.label}</button>)}
        </div>}
        {query.isPending ? <EmptyPanel role="status" compact>Loading reels…</EmptyPanel>
          : query.isError ? <EmptyPanel role="alert" tone="error" title="Reels couldn't load" actions={<button type="button" onClick={() => void query.refetch()} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Try again</button>} />
          : allReels.length > 0 && reels.length === 0 ? (
            <EmptyPanel icon={Clapperboard} compact title="No reels in this topic yet">Add its hashtag to a video's caption to file it here.</EmptyPanel>
          ) : reels.length === 0 ? (
            <EmptyPanel icon={Clapperboard} tone="highlight" title="No reels yet" actions={postLink}>
              Reels are short videos members post from their profile. Any topic is welcome. Add a hashtag such as #comedy, #music or #sports to file a video under a topic.
            </EmptyPanel>
          ) : (
            <div className="relative min-h-0 flex-1">
              <div ref={scroller} data-testid="reels-scroller" className="no-scrollbar h-full snap-y snap-mandatory overflow-y-auto overscroll-contain">
                {reels.map((r, i) => <ReelCard key={r.id} reel={r} active={i === index && !comments} near={Math.abs(i - index) <= 1} muted={muted} onMute={() => setMuted((m) => !m)} onComments={() => setComments(r)} viewer={user?.id} />)}
              </div>
              <div className="absolute right-3 top-1/2 hidden -translate-y-1/2 flex-col gap-2 lg:flex">
                <button type="button" aria-label="Previous reel" disabled={index === 0} onClick={() => go(-1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted disabled:opacity-40"><ChevronUp className="h-5 w-5" /></button>
                <button type="button" aria-label="Next reel" disabled={index >= reels.length - 1} onClick={() => go(1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted disabled:opacity-40"><ChevronDown className="h-5 w-5" /></button>
              </div>
            </div>
          )}
      </div>
      {comments && (
        <div className="fixed inset-0 z-[150] flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center" onClick={() => setComments(null)}>
          <div role="dialog" aria-label={`Likes and comments on @${comments.username}'s reel`} onClick={(e) => e.stopPropagation()} className="max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] ring-1 ring-border sm:rounded-2xl">
            <div className="mb-2 flex items-center justify-between"><p className="font-black">@{comments.username}</p><button type="button" aria-label="Close" onClick={() => setComments(null)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><X className="h-5 w-5" /></button></div>
            <SocialEngagement source="personal" postId={comments.postId} allowComments={comments.allowComments} defaultOpen />
          </div>
        </div>
      )}
    </AppShell>
  );
}
