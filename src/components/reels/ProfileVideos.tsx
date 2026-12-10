import { PostTime } from "@/components/PageKit";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { MessageCircleOff, Pencil, Play, Trash2, Video, X } from "lucide-react";
import { useNearViewport } from "@/hooks/useNearViewport";
import { ReelPlayer, useReelVideo } from "./ReelPlayer";
import type { Reel } from "@/lib/reels";

export type ProfileVideo = { mediaId: string; postId: string; caption: string; createdAt: string; allowComments: boolean; audience?: string | undefined; rating?: 'pg13' | 'r' | null };
/** Only the first few tiles download a preview frame; the rest wait until the member opens them. */
const PREVIEWS = 6;

function Tile({ video, viewer, preview, onOpen }: { video: ProfileVideo; viewer: string | undefined; preview: boolean; onOpen: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const near = useNearViewport(ref, "200px");
  const media = useReelVideo(video.mediaId, viewer, preview && near);
  return (
    <button ref={ref} type="button" onClick={onOpen} aria-label={`Play video${video.caption ? `: ${video.caption.slice(0, 80)}` : ""}`}
      className="group relative block aspect-[9/16] w-full overflow-hidden rounded-xl bg-muted ring-1 ring-border focus-visible:ring-3 focus-visible:ring-ring">
      {media.url && <video src={`${media.url}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" className="h-full w-full object-cover" />}
      <span className="absolute inset-0 flex items-center justify-center bg-background/10 transition group-hover:bg-background/30"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-background/70 backdrop-blur"><Play className="h-5 w-5" /></span></span>
      {!video.allowComments && <span className="absolute right-2 top-2 rounded-full bg-background/70 p-1.5" title="Comments are off"><MessageCircleOff className="h-3.5 w-3.5" /></span>}
      {video.caption && <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-background/90 to-transparent p-2 pt-8 text-left text-xs font-semibold"><span className="line-clamp-2 break-words">{video.caption}</span></span>}
    </button>
  );
}

/**
 * The Videos tab of a profile: a grid that opens the same swipe player as Reels. It shows the same
 * records as Reels (one post, one video), so anything removed here is gone there too.
 */
export function ProfileVideos({ videos, userId, username, viewer, mine, header = true, labels, onEdit, onDelete }: {
  videos: ProfileVideo[]; userId: string; username: string; viewer: string | undefined; mine: boolean;
  /** Off when the page already shows its own heading and Add Reel button. */
  header?: boolean;
  labels?: Record<string, string>; onEdit?: (postId: string) => void; onDelete?: (postId: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const reels: Reel[] = useMemo(() => videos.map((v) => ({ id: v.mediaId, mediaId: v.mediaId, postId: v.postId, userId, username, caption: v.caption, createdAt: v.createdAt, mine, allowComments: v.allowComments, rating: v.rating ?? null })), [videos, userId, username, mine]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = overflow; };
  }, [open]);
  // A video removed while its player is open closes the player.
  useEffect(() => { if (open && !videos.some((v) => v.mediaId === open)) setOpen(null); }, [videos, open]);

  return (
    <section data-testid="profile-videos" aria-label="Videos">
      {header && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-black">Videos <span className="text-sm font-semibold text-muted-foreground">{videos.length || ""}</span></h2>
        {mine && <Link to="/reels/new" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-black text-primary-foreground"><Video className="h-4 w-4" />Add Reel</Link>}
      </div>}
      {!videos.length
        ? <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{mine ? "You haven't posted a video yet." : "No videos to show yet."}</p>
        : <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {videos.map((v, i) => (
            <li key={v.mediaId} className="min-w-0">
              <Tile video={v} viewer={viewer} preview={i < PREVIEWS} onOpen={() => setOpen(v.mediaId)} />
              <PostTime iso={v.createdAt} className="mt-1 block text-[11px] text-muted-foreground" />
              {mine && (
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="min-w-0 truncate text-[11px] font-semibold text-muted-foreground">{(v.audience && labels?.[v.audience]) || ""}</span>
                  <span className="flex shrink-0">
                    {onEdit && <button type="button" aria-label="Edit caption and audience" onClick={() => onEdit(v.postId)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"><Pencil className="h-4 w-4" /></button>}
                    {onDelete && <button type="button" aria-label="Delete video" onClick={() => onDelete(v.postId)} className="flex h-11 w-11 items-center justify-center rounded-full text-destructive hover:bg-muted"><Trash2 className="h-4 w-4" /></button>}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Videos by @${username}`} className="fixed inset-0 z-[140] flex flex-col bg-background pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
          <div className="flex items-center justify-between px-2 py-1">
            <button type="button" aria-label="Close videos" onClick={() => setOpen(null)} className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><X className="h-5 w-5" /></button>
            <p className="truncate px-3 text-sm font-black">@{username}</p><span className="w-11" />
          </div>
          <ReelPlayer reels={reels} viewer={viewer} startAt={open} />
        </div>
      )}
    </section>
  );
}
