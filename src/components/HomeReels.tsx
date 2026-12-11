import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Clapperboard, Heart, MessageCircle, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useNearViewport } from "@/hooks/useNearViewport";
import { loadReelPosts } from "@/lib/feedProfilePosts.functions";
import { getSocialThread } from "@/lib/socialInteractions.functions";
import { reelFrameUsable, reelsFromPosts, type Reel } from "@/lib/reels";
import { RailEnd, HomeNote } from "@/components/HomeSection";
import { FeedAuthorAvatar } from "@/components/FeedAuthorAvatar";
import { PostTime } from "@/components/PageKit";
import { tx } from "@/lib/phase2Text";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";

/** Shown while the picture loads and whenever this device cannot show the video: the Reel's author and caption on a branded tile, never a blank box. */
function ReelPoster({ username, caption, loading }: { username: string; caption: string | null; loading: boolean }) {
  return (
    <div data-testid="reel-poster" className="absolute inset-0 flex flex-col items-center justify-end gap-1.5 bg-linear-to-b from-highlight/25 via-card to-background p-3 pb-4 text-center">
      <Clapperboard className={`h-7 w-7 text-highlight ${loading ? "motion-safe:animate-pulse" : ""}`} aria-hidden="true" />
      <p className="max-w-full truncate text-xs font-bold text-foreground">@{username}</p>
      {caption && <p className="line-clamp-3 text-[11px] leading-snug text-muted-foreground">{caption}</p>}
    </div>
  );
}

/**
 * The Reel's own first frame, fetched through the same per-request permission check as the Reels page; it never plays here.
 * The picture counts as shown only once the browser has really decoded a frame (a video with no picture size is treated as
 * unsupported), so an unsupported format, a refused read or a slow connection leaves the poster in place instead of a blank tile.
 */
export function ReelThumb({ mediaId, viewer, username, caption }: { mediaId: string; viewer: string | undefined; username: string; caption: string | null }) {
  const holder = useRef<HTMLDivElement>(null);
  const near = useNearViewport(holder, "300px");
  const [url, setUrl] = useState<string | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "shown" | "fallback">("loading");
  useEffect(() => {
    if (!near) return;
    setState("loading"); setUrl(null); setPicture(null);
    let blob: string | null = null; let cancelled = false; const controller = new AbortController();
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const headers: Record<string, string> = token ? { Authorization: tx("Bearer {{label}}", { label: token }) } : {};
        // The stored picture comes first: it shows on every device, whatever video formats that device can play.
        const stored = await fetch(`/api/personal-media/${mediaId}?poster=1`, { headers, cache: "no-store", signal: controller.signal }).catch(() => null);
        if (stored?.ok) {
          const image = await stored.blob();
          if (cancelled) return;
          blob = URL.createObjectURL(image); setPicture(blob); return;
        }
        if (cancelled) return;
        // Reels published before pictures were stored: try the video's own first frame, else the stand-in picture.
        const res = await fetch(`/api/personal-media/${mediaId}`, { headers, cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error("unavailable");
        const bytes = await res.blob();
        if (cancelled) return;
        blob = URL.createObjectURL(bytes); setUrl(blob);
      } catch { if (!cancelled) setState("fallback"); }
    })();
    return () => { cancelled = true; controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [mediaId, viewer, near]);
  return (
    <div ref={holder} className="absolute inset-0" data-reel-thumb={state}>
      {state !== "shown" && <ReelPoster username={username} caption={caption} loading={state === "loading"} />}
      {picture && state !== "fallback" && (
        <img src={picture} alt="" data-testid="reel-stored-picture" onLoad={() => setState("shown")} onError={() => setState("fallback")}
          className={`pointer-events-none h-full w-full object-cover ${state === "shown" ? "" : "invisible"}`} />
      )}
      {url && state !== "fallback" && (
        <video
          src={`${url}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true"
          onLoadedMetadata={(e) => setState(reelFrameUsable(e.currentTarget.videoWidth, e.currentTarget.videoHeight) ? "shown" : "fallback")}
          onLoadedData={(e) => setState(reelFrameUsable(e.currentTarget.videoWidth, e.currentTarget.videoHeight) ? "shown" : "fallback")}
          onError={() => setState("fallback")}
          className={`pointer-events-none h-full w-full object-cover ${state === "shown" ? "" : "invisible"}`}
        />
      )}
    </div>
  );
}

/** Real reaction and comment counts for members; visitors who are not signed in cannot read them, so nothing is shown. */
function ReelCounts({ postId }: { postId: string }) {
  const { user } = useAuth();
  const get = useServerFn(getSocialThread);
  const q = useQuery({ queryKey: ["home-reel-counts", user?.id, postId], enabled: !!user, retry: false, staleTime: 60_000, queryFn: () => get({ data: { source: "personal", postId, limit: 100 } }) });
  if (!q.data) return null;
  const reactions = q.data.reactions.filter((r) => r.kind === "post").reduce((n, r) => n + r.count, 0);
  const comments = `${q.data.comments.length}${q.data.hasMore ? "+" : ""}`;
  return (
    <p className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" aria-hidden="true" />{reactions}<span className="sr-only"> {tx("reactions")}</span></span>
      <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />{comments}<span className="sr-only"> {tx("comments")}</span></span>
    </p>
  );
}

function ReelCard({ reel, viewer }: { reel: Reel; viewer: string | undefined }) {
  return (
    <article className="home-card flex min-w-0 flex-col overflow-hidden">
      <Link to="/reels" search={{ reel: reel.id }} aria-label={`Watch Reel by @${reel.username}${reel.caption ? `: ${reel.caption.slice(0, 80)}` : ""}`} className="group relative block aspect-[9/14] overflow-hidden bg-muted">
        <ReelThumb mediaId={reel.mediaId} viewer={viewer} username={reel.username} caption={reel.caption} />
        <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-background/80 via-transparent to-transparent" />
        <span aria-hidden="true" className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background/70 text-highlight ring-1 ring-highlight/40 motion-safe:transition-transform motion-safe:group-hover:scale-110"><Play className="h-4 w-4 fill-current" /></span>
      </Link>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 p-2.5">
        <div className="shrink-0"><FeedAuthorAvatar userId={reel.userId} username={reel.username} /></div>
        <div className="min-w-0">
          <Link to="/@{$username}" params={{ username: reel.username }} className="block truncate text-xs font-semibold text-primary">@{reel.username}</Link>
          {reel.caption && <p className="line-clamp-2 text-xs leading-snug">{reel.caption}</p>}
          <PostTime iso={reel.createdAt} className="text-[11px] text-muted-foreground" />
          <ReelCounts postId={reel.postId} />
        </div>
      </div>
    </article>
  );
}

/**
 * Homepage Reels: the newest Reels this viewer is allowed to see (the same list the Reels page uses),
 * each with its own video picture, author, caption and real engagement. A card opens that Reel in the Reels viewer.
 */
export function HomeReels({ limit = 6, onEmpty }: { limit?: number; onEmpty?: (empty: boolean) => void }) {
  const { user, loading } = useAuth();
  const load = useServerFn(loadReelPosts);
  const query = useQuery({ queryKey: ["home-reels", user?.id ?? "guest"], enabled: !loading, staleTime: 30_000, refetchInterval: 60_000, queryFn: () => load({ data: { before: null } }) });
  const { preferences } = useDiscoveryPreferences();
  const reels = reelsFromPosts(query.data?.posts ?? []).filter(r => discoveryAllowed(preferences, preferences.search ? `${r.caption ?? ''} @${r.username}` : r.caption)).slice(0, limit);
  const none = query.isSuccess && reels.length === 0;
  useEffect(() => { if (query.isSuccess) onEmpty?.(none); }, [query.isSuccess, none, onEmpty]);
  if (query.isError) return <HomeNote role="alert" tone="error">{tx("Reels couldn’t load.")}</HomeNote>;
  if (!query.isSuccess) return <HomeNote icon={Clapperboard} role="status">{tx("Loading Reels…")}</HomeNote>;
  if (none) return <HomeNote icon={Clapperboard}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.reels))}</HomeNote>;
  return (
    <div className="home-rail no-scrollbar flex snap-x overscroll-x-contain gap-3 overflow-x-auto pb-1 *:w-44 *:shrink-0 *:snap-start sm:*:w-48 lg:*:w-52" data-testid="home-reels">
      {reels.map((r) => <ReelCard key={r.id} reel={r} viewer={user?.id} />)}
      <RailEnd />
    </div>
  );
}
