// Shared, browser-safe definitions for the Owner/Admin Content Archive.
export const ARCHIVE_FOLDERS = [
  { key: "removed_posts", label: "Removed Posts", recorded: true },
  { key: "removed_photos", label: "Removed Photos", recorded: true },
  { key: "removed_videos", label: "Removed Videos", recorded: true },
  { key: "removed_profile_posts", label: "Removed Profile Posts", recorded: true },
  { key: "removed_stories", label: "Removed Stories", recorded: true },
  { key: "edited_history", label: "Edited Content History", recorded: true },
  { key: "restored", label: "Restored Content", recorded: true },
  { key: "moderation_actions", label: "Moderation Actions", recorded: true },
  { key: "removed_reels", label: "Removed Reels", recorded: false },
  { key: "removed_comments", label: "Removed Comments", recorded: false },
  { key: "removed_messages", label: "Removed Messages", recorded: false },
  { key: "removed_profile_photos", label: "Removed Profile Photos", recorded: false },
  { key: "removed_cover_photos", label: "Removed Cover Photos", recorded: false },
] as const;
export type ArchiveFolder = (typeof ARCHIVE_FOLDERS)[number]["key"];
export const RECORDED_FOLDERS = ARCHIVE_FOLDERS.filter((f) => f.recorded).map((f) => f.key);
/** Only these roles may open the archive. Moderators and support staff may not. */
export const ARCHIVE_ROLES = ["owner", "admin"] as const;
export const canOpenArchive = (roles: readonly string[]) => roles.some((r) => (ARCHIVE_ROLES as readonly string[]).includes(r));
export const ARCHIVE_PAGE_SIZE = 25;

export type ArchiveRecord = {
  id: string; folder: ArchiveFolder; type: "post" | "story" | "edit" | "action";
  author_id: string | null; author_username: string | null;
  content: string | null; previous_content: string | null;
  media_url: string | null; media_urls: string[]; previous_media_url: string | null; is_video: boolean; protected_media: boolean;
  parent_id: string | null; parent_type: "post" | "story" | null;
  created_at: string | null; edited_at: string | null; removed_at: string | null;
  removed_by: string | null; reason: string | null; retain_until: string | null;
  action: string | null; actor_username: string | null; action_at: string | null;
  comment_count: number | null; can_restore: boolean;
};

export const isVideoUrl = (u?: string | null) => !!u && /\.(mp4|webm|mov)(\?|$)/i.test(u);

/** Exact Eastern Time, including the EST/EDT label, for audit work. */
export function easternStamp(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZoneName: "short" }).format(d);
}
export function localStamp(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
}
/** Turns a picked calendar day into the UTC instants that bound it in Eastern Time. */
export function easternDayBounds(day: string, end: boolean) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const noonUtc = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(noonUtc.getTime())) return null;
  const hourInEt = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false }).format(noonUtc));
  const offsetHours = 12 - hourInEt; // 5 in winter, 4 in summer
  const start = new Date(`${day}T00:00:00Z`).getTime() + offsetHours * 3600_000;
  return new Date(end ? start + 24 * 3600_000 : start).toISOString();
}
