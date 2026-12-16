import { EarlyMemberMark } from "@/components/EarlyMemberMark";
import { SaveItemButton } from "@/components/SaveItemButton";
import { PostTime } from "@/components/PageKit";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, EyeOff, Loader2, MessageCircle, Pause, Play, Share2, Volume2, VolumeX, X } from "lucide-react";
import { FollowButton } from "@/components/FollowButton";
import { SocialEngagement } from "@/components/SocialEngagement";
import { PostRepostButton, PostShareSheet } from "@/components/PostShare";
import { supabase } from "@/integrations/supabase/client";
import { captionParts, type FeedReason, type Reel } from "@/lib/reels";
import { reelCategoryLabel } from "@/lib/reelCategories";
import { tx } from "@/lib/phase2Text";

export type PlayerReel = Reel & { reason?: FeedReason; matched?: string[] };
const WINDOW = 6;

/** Loads the video through the same permission check as the feed, only when the reel is close to the screen. */
export function useReelVideo(mediaId: string, viewer: string | undefined, near: boolean) {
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

function reasonText(reel: PlayerReel) {
  if (reel.reason === "interest") return `Your interests: ${(reel.matched ?? []).slice(0, 2).map(reelCategoryLabel).join(", ")}`;
  if (reel.reason === "following") return "From someone you follow";
  if (reel.reason === "discover") return "New for you";
  return null;
}

function ReelCard({ reel, active, near, muted, onMute, onComments, onShare, onHide, viewer }: { reel: PlayerReel; active: boolean; near: boolean; muted: boolean; onMute: () => void; onComments: () => void; onShare: () => void; onHide?: (() => void) | undefined; viewer: string | undefined }) {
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
  const rail = "flex min-h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-full bg-background/60 text-[10px] font-bold text-foreground backdrop-blur";
  const why = reasonText(reel);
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
        {why && <p data-testid="reel-reason" className="absolute left-3 top-3 max-w-[70%] truncate rounded-full bg-background/70 px-3 py-1 text-[11px] font-bold backdrop-blur">{why}</p>}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-background/90 via-background/40 to-transparent p-4 pr-20 pt-16">
          <div className="pointer-events-auto flex items-center gap-2">
            <Link to="/@{$username}" params={{ username: reel.username }} className="min-w-0 truncate text-sm font-black hover:underline">@{reel.username}</Link>
            <EarlyMemberMark userId={reel.userId} />
            {reel.rating === "r" && <span title="Rated R: mature language and themes, shown to verified adults" className="shrink-0 rounded-md bg-background/70 px-1.5 py-0.5 text-[11px] font-black backdrop-blur">R</span>}
            {!reel.mine && <FollowButton userId={reel.userId} />}
            {reel.mine && <Link to="/post/$kind/$id" params={{ kind: "profile", id: reel.postId }} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-background/70 px-3 text-xs font-bold backdrop-blur hover:underline">Edit caption</Link>}
          </div>
          <PostTime iso={reel.createdAt} className="mt-1 block text-xs text-foreground" />
          {reel.caption && <p className="pointer-events-auto mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-sm">{captionParts(reel.caption).map((p, i) => p.tag ? <Link key={i} to="/reels" search={{ tab: "categories", topic: `#${p.tag}` }} className="font-bold text-primary hover:underline">{p.text}</Link> : <span key={i}>{p.text}</span>)}</p>}
        </div>
        <div className="absolute bottom-6 right-2 flex flex-col items-center gap-2">
          {media.url && <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={() => setPaused((p) => !p)} className={rail}>{paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}</button>}
          <button type="button" aria-label={muted ? "Turn sound on" : "Mute"} onClick={onMute} className={rail}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
          <button type="button" aria-label="Likes and comments" onClick={onComments} className={rail}><MessageCircle className="h-5 w-5" /></button>
          {!reel.mine && viewer && <PostRepostButton rail source="personal" postId={reel.postId} enabled={near} className={rail} />}
          {near && <SaveItemButton rail source="reel" itemId={reel.id} className={rail} />}
          <button type="button" aria-label="Share" onClick={onShare} className={rail}><Share2 className="h-5 w-5" /></button>
          {!reel.mine && viewer && onHide && <button type="button" data-testid="reel-hide" aria-label={tx("Hide this post")} title={tx("Hide this post")} onClick={onHide} className={rail}><EyeOff className="h-5 w-5" /></button>}
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-foreground/15" aria-hidden="true"><div className="h-full bg-primary" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      </div>
    </article>
  );
}

/**
 * Vertical swipe player. Only a few reels are on the page at a time, only the current one and its two
 * neighbours download, and a reel that leaves the screen stops playing and stops downloading.
 */
export function ReelPlayer({ reels, viewer, startAt, onWatched, onNearEnd, onHide, footer }: { reels: PlayerReel[]; viewer: string | undefined; startAt?: string | undefined; onWatched?: (id: string) => void; onNearEnd?: () => void; onHide?: (reel: PlayerReel) => void; footer?: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const start = Math.max(0, startAt ? reels.findIndex((r) => r.id === startAt || r.postId === startAt) : 0);
  const [index, setIndex] = useState(start);
  const [shown, setShown] = useState(Math.max(WINDOW, start + 3));
  const [muted, setMuted] = useState(true);
  const [comments, setComments] = useState<PlayerReel | null>(null);
  const [sharing, setSharing] = useState<PlayerReel | null>(null);
  const visible = reels.slice(0, shown);
  const ids = visible.map((r) => r.id).join(",");

  useEffect(() => {
    if (!start) return;
    const root = scroller.current;
    root?.scrollTo({ top: start * root.clientHeight });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const root = scroller.current; if (!root || !visible.length) return;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { const i = visible.findIndex((r) => r.id === (e.target as HTMLElement).dataset["reel"]); if (i >= 0) setIndex(i); }
    }, { root, threshold: 0.6 });
    root.querySelectorAll("[data-reel]").forEach((el) => seen.observe(el));
    return () => seen.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  const current = visible[index]?.id;
  useEffect(() => {
    if (current) onWatched?.(current);
    if (index >= shown - 3 && shown < reels.length) setShown((n) => Math.min(reels.length, n + WINDOW));
    if (index >= reels.length - 3) onNearEnd?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, index, reels.length]);
  function go(d: 1 | -1) {
    const root = scroller.current; if (!root) return;
    root.scrollBy({ top: d * root.clientHeight, behavior: "smooth" });
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (comments || sharing || /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? "")) return;
      if (e.key === "ArrowDown") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp") { e.preventDefault(); go(-1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} data-testid="reels-scroller" className="no-scrollbar h-full snap-y snap-mandatory overflow-y-auto overscroll-contain">
        {visible.map((r, i) => <ReelCard key={r.id} reel={r} active={i === index && !comments && !sharing} near={Math.abs(i - index) <= 1} muted={muted} onMute={() => setMuted((m) => !m)} onComments={() => setComments(r)} onShare={() => setSharing(r)} onHide={onHide ? () => onHide(r) : undefined} viewer={viewer} />)}
        {footer}
      </div>
      <div className="absolute right-3 top-1/2 hidden -translate-y-1/2 flex-col gap-2 lg:flex">
        <button type="button" aria-label="Previous reel" disabled={index === 0} onClick={() => go(-1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted disabled:opacity-40"><ChevronUp className="h-5 w-5" /></button>
        <button type="button" aria-label="Next reel" disabled={index >= reels.length - 1} onClick={() => go(1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted disabled:opacity-40"><ChevronDown className="h-5 w-5" /></button>
      </div>
      {sharing && <PostShareSheet source="personal" postId={sharing.postId} onClose={() => setSharing(null)} />}
      {comments && (
        <div className="fixed inset-0 z-[150] flex items-end justify-center bg-background/70 backdrop-blur-sm sm:items-center" onClick={() => setComments(null)}>
          <div role="dialog" aria-label={`Likes and comments on @${comments.username}'s reel`} onClick={(e) => e.stopPropagation()} className="max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] ring-1 ring-border sm:rounded-2xl">
            <div className="mb-2 flex items-center justify-between"><p className="font-black">@{comments.username}</p><button type="button" aria-label="Close" onClick={() => setComments(null)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><X className="h-5 w-5" /></button></div>
            <SocialEngagement source="personal" postId={comments.postId} allowComments={comments.allowComments} defaultOpen />
          </div>
        </div>
      )}
    </div>
  );
}
