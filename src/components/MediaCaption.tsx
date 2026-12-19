import { Link } from "@tanstack/react-router";
import { tx } from "@/lib/phase2Text";

export type MediaKind = "profile_picture" | "cover_photo" | "store_logo" | "store_banner" | "photo";
const KIND_LABEL: Record<MediaKind, string> = { profile_picture: "Profile picture", cover_photo: "Cover photo", store_logo: "Store logo", store_banner: "Store banner", photo: "Photo" };
export const mediaKindLabel = (kind: MediaKind) => KIND_LABEL[kind];
/** A date is shown only when one is really known; an unknown or unreadable date shows nothing. */
export function mediaDateText(date: string | null | undefined): string | null {
  if (!date) return null;
  const at = new Date(date);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Shown under every enlarged picture: whose it is (a link to their profile), what it is, and when it was added if known. */
export function MediaCaption({ username, kind, date, store, onNavigate, className = "" }: { username?: string | null; kind: MediaKind; date?: string | null; store?: boolean; onNavigate?: () => void; className?: string }) {
  const name = (username ?? "").replace(/^@/, "").trim();
  const when = mediaDateText(date);
  return (
    <div data-testid="media-caption" className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${className}`}>
      {name && <Link to="/@{$username}" params={{ username: name }} onClick={onNavigate} className="font-bold text-primary underline-offset-2 hover:underline">@{name}</Link>}
      <span className="text-muted-foreground">{tx(KIND_LABEL[kind])}</span>
      {when && <time dateTime={date ?? undefined} className="text-muted-foreground">{when}</time>}
      {name && store && <Link to="/seller/$username" params={{ username: name }} onClick={onNavigate} className="font-semibold text-primary underline-offset-2 hover:underline">{tx("Visit Store")}</Link>}
    </div>
  );
}
