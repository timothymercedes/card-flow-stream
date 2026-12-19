import { useEffect, useState } from "react";
import { Button } from '@/components/ui/button';
import { ActivityDot } from "@/components/ActivityDot";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { MediaCaption } from "@/components/MediaCaption";

/**
 * Profile picture that enlarges in a centered viewer when clicked.
 * Usernames navigate separately; this control never navigates.
 * Without a picture it shows initials and is not clickable.
 */
export function AvatarLightbox({
  src,
  username,
  sizeClass = "h-8 w-8",
  textClass = "text-xs",
  className = "",
  userId,
}: {
  src?: string | null;
  username?: string | null;
  sizeClass?: string;
  textClass?: string;
  className?: string;
  /** When given, the member's activity indicator sits at the bottom-right of the picture. */
  userId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); setOpen(false); }, [src]);
  const name = (username || "").trim();
  const initials = (name.replace(/^@/, "").slice(0, 2) || "?").toUpperCase();
  const showImage = !!src && !broken;
  const face = (
    <span className={`flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted ${className}`}>
      {showImage ? (
        <img src={src ?? undefined} alt="" className="h-full w-full object-cover object-center" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className={`font-bold text-muted-foreground ${textClass}`}>{initials}</span>
      )}
    </span>
  );
  const dot = userId ? <ActivityDot userId={userId} /> : null;
  if (!showImage) return <span className={userId ? "relative inline-flex shrink-0" : undefined} aria-label={name ? `@${name}` : undefined}>{face}{dot}</span>;
  return (
    <>
      <Button variant="ghost"
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        aria-label={name ? `Enlarge @${name}'s profile picture` : "Enlarge profile picture"}
        className={`h-auto shrink-0 rounded-full p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${userId ? "relative overflow-visible" : ""}`}
      >
        {face}{dot}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(92vw,640px)] max-w-[92vw] border-0 bg-transparent p-0 shadow-none [&>button]:bg-background/80 [&>button]:p-1.5 [&>button]:opacity-100">
          <DialogTitle className="sr-only">{name ? `@${name}'s profile picture` : "Profile picture"}</DialogTitle>
          <DialogDescription className="sr-only">Enlarged profile picture. Press Escape or click outside to close.</DialogDescription>
          <img src={src ?? undefined} alt={name ? `@${name}'s profile picture` : "Profile picture"} className="mx-auto h-auto max-h-[80dvh] w-full rounded-xl object-contain" />
          <MediaCaption username={name} kind="profile_picture" onNavigate={() => setOpen(false)} className="mt-2 justify-center rounded-lg bg-background/90 px-3 py-2" />
        </DialogContent>
      </Dialog>
    </>
  );
}
