/**
 * The one Photos gallery on a personal profile. Photos holds only personal pictures: profile pictures, cover photos,
 * store logos, store banners and photos the member uploaded themselves. Vault items, trade and product announcements
 * and store redesign notices are never Photos, however they reached Community (Owner rule, Dec 20 2026).
 */
export type PhotoUse = 'profile_picture' | 'cover_photo' | 'store_logo' | 'store_banner' | 'uploaded';
export type PhotoCategory = 'all' | PhotoUse;
export const PHOTO_CATEGORIES: readonly { key: PhotoCategory; label: string }[] = [
  { key: 'all', label: 'All Photos' },
  { key: 'profile_picture', label: 'Profile Pictures' },
  { key: 'cover_photo', label: 'Cover Photos' },
  { key: 'store_logo', label: 'Store Logos' },
  { key: 'store_banner', label: 'Store Banners' },
  { key: 'uploaded', label: 'Uploaded Photos' },
];
export const PHOTO_USE_LABEL: Record<PhotoUse, string> = { profile_picture: 'Profile picture', cover_photo: 'Cover photo', store_logo: 'Store logo', store_banner: 'Store banner', uploaded: 'Photo' };

/** Storage that holds Vault and catalog pictures; a picture kept there is inventory, not a personal photo. */
const INVENTORY_STORAGE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/vault-images\//;
const VIDEO = /\.(mp4|mov|webm|m4v)(\?|#|$)/i;

/**
 * Whether a Community post is a photo the member posted themselves. Automatic posts (Vault items, trades, products,
 * store redesigns, picture changes) are not: picture changes already appear once from the picture history.
 */
export function isPersonalPhotoPost(post: { image_url?: string | null; activity_kind?: string | null }): boolean {
  const url = post.image_url;
  if (!url || post.activity_kind) return false;
  return !VIDEO.test(url) && !INVENTORY_STORAGE.test(url);
}

/** One identity per stored file, so the same picture reached two ways is shown once. */
export function photoKey(ref: { bucket: string; path: string } | { url: string } | { mediaId: string }): string {
  if ('bucket' in ref) return `${ref.bucket}/${ref.path}`;
  if ('mediaId' in ref) return `media:${ref.mediaId}`;
  const m = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/.exec(ref.url);
  if (!m) return ref.url.split('?')[0] ?? ref.url;
  let path = m[2] ?? '';
  try { path = decodeURIComponent(path); } catch { /* keep as written */ }
  return `${m[1]}/${path}`;
}

export type GalleryRecord<A extends { key: string } = { key: string }, I = unknown> = {
  key: string;
  /** Every way this picture is or was used; one picture can be both a profile picture and a store logo. */
  uses: PhotoUse[];
  /** The uses that are in use right now. */
  inUse: PhotoUse[];
  date: string | null;
  hidden: boolean;
  /** How to draw it; a record without one only adds what it knows to the same picture found another way. */
  image: I | null;
  engagement: { source: 'feed' | 'personal'; postId: string; photoId?: string; allowComments: boolean } | null;
  caption?: string | null;
  actions: A[];
};

const earlier = (a: string | null, b: string | null) => {
  if (!a) return b; if (!b) return a;
  const x = Date.parse(a), y = Date.parse(b);
  if (Number.isNaN(x)) return b; if (Number.isNaN(y)) return a;
  return y < x ? b : a;
};
const union = <T,>(a: T[], b: T[]) => [...a, ...b.filter((v) => !a.includes(v))];

/**
 * One entry per stored picture. Records for the same file are joined: every use is kept, the original (earliest
 * known) date wins, and the first record's own picture, reactions and actions lead. Newest first, unknown dates last.
 */
export function mergeGalleryRecords<R extends GalleryRecord<{ key: string }, unknown>>(records: readonly R[]): R[] {
  const byKey = new Map<string, R>();
  for (const r of records) {
    const had = byKey.get(r.key);
    if (!had) { byKey.set(r.key, { ...r, uses: [...r.uses], inUse: [...r.inUse], actions: [...r.actions] }); continue; }
    had.uses = union(had.uses, r.uses);
    had.inUse = union(had.inUse, r.inUse);
    had.date = earlier(had.date, r.date);
    // Hidden only when every record of the picture is hidden; the picture in use is never hidden.
    had.hidden = had.hidden && r.hidden;
    had.image = had.image ?? r.image;
    had.engagement = had.engagement ?? r.engagement;
    had.caption = had.caption || r.caption || null;
    had.actions = [...had.actions, ...r.actions.filter((a) => !had.actions.some((x) => x.key === a.key))];
  }
  const out = [...byKey.values()].filter((r) => r.image !== null).map((r) => (r.inUse.length ? { ...r, hidden: false } : r));
  const time = (d: string | null) => { const t = d ? Date.parse(d) : NaN; return Number.isNaN(t) ? -Infinity : t; };
  return out.map((r, i) => ({ r, i })).sort((a, b) => time(b.r.date) - time(a.r.date) || a.i - b.i).map((x) => x.r);
}

export const inCategory = (r: { uses: readonly PhotoUse[] }, category: PhotoCategory) => category === 'all' || r.uses.includes(category);
export function categoryCounts(records: readonly { uses: readonly PhotoUse[] }[]): Record<PhotoCategory, number> {
  const out: Record<PhotoCategory, number> = { all: records.length, profile_picture: 0, cover_photo: 0, store_logo: 0, store_banner: 0, uploaded: 0 };
  for (const r of records) for (const u of new Set(r.uses)) out[u] += 1;
  return out;
}
