/**
 * A member's picture history. A profile picture, cover photo, store logo or store banner that has been replaced stays
 * in the member's Photos for visitors until the member hides or deletes it (Owner rule, Dec 19 2026). A picture the
 * member removed without replacing it goes private. Recovered pictures return with the visibility they had when in use.
 */
export const ALBUM_BUCKET = 'avatars';
export const STORE_PICTURE_BUCKET = 'listing-images';
export const PRIVATE_PICTURE_BUCKET = 'personal-profile-media';
export type AlbumKind = 'profile_picture' | 'cover_photo' | 'store_logo' | 'store_banner';
/** post_id: the picture's own Community post, when it has one; reactions and comments there are the same everywhere. */
export type AlbumPicture = { id: string; url: string; uploaded_at: string | null; kind: AlbumKind; post_id?: string | null };
/** The three pictures kept on the account itself, with the storage each one lives in. */
export const ACCOUNT_PICTURES = [
  { kind: 'profile_picture', bucket: ALBUM_BUCKET, column: 'avatar_url' },
  { kind: 'store_logo', bucket: STORE_PICTURE_BUCKET, column: 'store_logo_url' },
  { kind: 'store_banner', bucket: STORE_PICTURE_BUCKET, column: 'banner_url' },
] as const;

/**
 * The visibility a recovered picture returns with: what it had while it was in use. Profile pictures were shown to
 * everyone; store logos and banners were public only on an approved store. A picture whose file is gone (deleted) or
 * that lived in private storage is never made public here.
 */
export function restoredVisibility(row: { kind: string; bucket: string; fileExists: boolean }, storeApproved: boolean): 'public' | 'private' {
  if (!row.fileExists) return 'private';
  if (row.kind === 'profile_picture' && row.bucket === ALBUM_BUCKET) return 'public';
  if ((row.kind === 'store_logo' || row.kind === 'store_banner') && row.bucket === STORE_PICTURE_BUCKET) return storeApproved ? 'public' : 'private';
  return 'private';
}
/** Store pictures in a member's history are shown to visitors only while the store itself is public. */
export const storeIsPublic = (p: { is_seller?: boolean | null; seller_status?: string | null } | null | undefined) => !!p && p.is_seller === true && p.seller_status === 'approved';

/** The storage path of a profile picture that lives in this member's own folder of the public pictures bucket, else null. */
export function avatarPathFromUrl(url: string | null | undefined, userId: string, base: string): string | null {
  return ownedPicturePath(url, userId, base, ALBUM_BUCKET);
}
/** The storage path of a picture in this member's own folder of one public bucket, else null. */
export function ownedPicturePath(url: string | null | undefined, userId: string, base: string, bucket: string): string | null {
  if (!url || !/^[0-9a-f-]{36}$/i.test(userId) || !/^[a-z-]+$/.test(bucket)) return null;
  const prefix = `${base.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/`;
  if (!url.startsWith(prefix)) return null;
  let path: string;
  try { path = decodeURIComponent(url.slice(prefix.length).split('?')[0] ?? ''); } catch { return null; }
  return new RegExp(`^${userId}/[A-Za-z0-9._-]{1,120}$`, 'i').test(path) && !path.includes('..') ? path : null;
}

export type AlbumRow = { id: string; object_path: string; is_current: boolean; visibility: string };
export type AlbumChange = { id: string; is_current: boolean; visibility?: 'public' | 'private' };
/**
 * What must change so the album agrees with the picture in use now.
 * Replaced by a new picture: the earlier one stays in Photos (public). Removed without a replacement: it is no
 * longer current and goes private. The picture in use is marked current.
 */
export function albumChanges(rows: readonly AlbumRow[], currentPath: string | null, hasPicture: boolean = !!currentPath): { changes: AlbumChange[]; add: string | null } {
  const changes: AlbumChange[] = [];
  for (const r of rows) {
    if (r.object_path === currentPath) { if (!r.is_current) changes.push({ id: r.id, is_current: true }); continue; }
    // hasPicture covers a new picture kept somewhere this album cannot record (an outside address): the old one was still replaced.
    if (r.is_current) changes.push(currentPath || hasPicture ? { id: r.id, is_current: false, visibility: 'public' } : { id: r.id, is_current: false, visibility: 'private' });
  }
  return { changes, add: currentPath && !rows.some((r) => r.object_path === currentPath) ? currentPath : null };
}

/**
 * A hidden picture is moved out of public storage so its old address stops working (Owner rule, Dec 20 2026). The
 * private name records where it came from, so showing it again puts the same file back at the same address.
 */
export const PUBLIC_PICTURE_BUCKETS = [ALBUM_BUCKET, STORE_PICTURE_BUCKET] as const;
const SEALED = /^hidden\.(avatars|listing-images)\.([A-Za-z0-9._-]{1,100})$/;
/** Where a hidden picture is kept in private storage, or null when this file cannot be moved safely. */
export function sealedPath(userId: string, bucket: string, objectPath: string): string | null {
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !(PUBLIC_PICTURE_BUCKETS as readonly string[]).includes(bucket)) return null;
  const name = objectPath.startsWith(`${userId}/`) ? objectPath.slice(userId.length + 1) : '';
  return /^[A-Za-z0-9._-]{1,100}$/.test(name) && !name.includes('..') ? `${userId}/hidden.${bucket}.${name}` : null;
}
/** The public place a hidden picture came from, or null when the path is not a hidden picture of this member. */
export function sealedOrigin(userId: string, objectPath: string): { bucket: string; path: string } | null {
  if (!objectPath.startsWith(`${userId}/`)) return null;
  const m = objectPath.slice(userId.length + 1).match(SEALED);
  return m && !m[2]!.includes('..') ? { bucket: m[1]!, path: `${userId}/${m[2]!}` } : null;
}

export type DeleteCheck = { ok: true; removeFile: boolean } | { ok: false; reason: string };
/** Whether the owner may delete one album picture, and whether its file goes too. */
export function albumDeleteCheck(row: { user_id: string; bucket: string; object_path: string; is_current: boolean; kind?: string } | null, userId: string, inUse: boolean, inCommunityPost: boolean): DeleteCheck {
  if (!row || row.user_id !== userId) return { ok: false, reason: 'Picture not found.' };
  const earlierCover = row.bucket === PRIVATE_PICTURE_BUCKET && row.kind === 'cover_photo';
  const hidden = row.bucket === PRIVATE_PICTURE_BUCKET && !!sealedOrigin(userId, row.object_path);
  if (row.bucket !== 'avatars' && row.bucket !== 'listing-images' && !earlierCover && !hidden) return { ok: false, reason: 'This picture is managed from its own editor.' };
  if (row.is_current || inUse) return { ok: false, reason: 'This picture is in use now. Change or remove it first, then delete it here.' };
  // A file is removed only from the member's own folder, and never while one of their Community posts still shows it.
  return { ok: true, removeFile: row.object_path.startsWith(`${userId}/`) && !row.object_path.includes('..') && !inCommunityPost };
}

/**
 * Whether one earlier picture may be delivered to a viewer. The owner always sees their own. Anyone else sees it only
 * while it is public and no longer in use (the picture in use has its own rule), a store picture only on a public
 * store, and an earlier cover photo only when the viewer may see that member's profile.
 */
export function historyPictureViewable(row: { kind: string; bucket: string; visibility: string; is_current: boolean }, v: { isOwner: boolean; storeApproved: boolean; profileVisible: boolean }): boolean {
  if (v.isOwner) return true;
  if (row.visibility !== 'public' || row.is_current) return false;
  if (row.kind === 'profile_picture') return row.bucket === ALBUM_BUCKET;
  if (row.kind === 'store_logo' || row.kind === 'store_banner') return row.bucket === STORE_PICTURE_BUCKET && v.storeApproved;
  if (row.kind === 'cover_photo') return row.bucket === PRIVATE_PICTURE_BUCKET && v.profileVisible;
  return false;
}
