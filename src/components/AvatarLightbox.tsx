import { useEffect, useState } from "react";
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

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
}: {
  src?: string | null;
  username?: string | null;
  sizeClass?: string;
  textClass?: string;
  className?: string;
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
  if (!showImage) return <span aria-label={name ? `@${name}` : undefined}>{face}</span>;
  return (
    <>
      <Button variant="ghost"
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        aria-label={name ? `Enlarge @${name}'s profile picture` : "Enlarge profile picture"}
        className="h-auto shrink-0 rounded-full p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        {face}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(92vw,640px)] max-w-[92vw] border-0 bg-transparent p-0 shadow-none [&>button]:bg-background/80 [&>button]:p-1.5 [&>button]:opacity-100">
          <DialogTitle className="sr-only">{name ? `@${name}'s profile picture` : "Profile picture"}</DialogTitle>
          <DialogDescription className="sr-only">Enlarged profile picture. Press Escape or click outside to close.</DialogDescription>
          <img src={src ?? undefined} alt={name ? `@${name}'s profile picture` : "Profile picture"} className="mx-auto h-auto max-h-[85dvh] w-full rounded-xl object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
