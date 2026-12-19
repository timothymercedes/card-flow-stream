/**
 * A member's profile-picture album. A picture that was the member's profile picture and has been replaced stays in
 * their Photos for visitors until the member deletes it (Owner rule, Dec 19 2026). A picture the member removed
 * without replacing it, and pictures recovered from before the album existed, stay private until the member shows them.
 */
export const ALBUM_BUCKET = 'avatars';
export type AlbumPicture = { id: string; url: string; uploaded_at: string | null };

/** The storage path of a profile picture that lives in this member's own folder of the public pictures bucket, else null. */
export function avatarPathFromUrl(url: string | null | undefined, userId: string, base: string): string | null {
  if (!url || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const prefix = `${base.replace(/\/$/, '')}/storage/v1/object/public/${ALBUM_BUCKET}/`;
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
export function albumChanges(rows: readonly AlbumRow[], currentPath: string | null): { changes: AlbumChange[]; add: string | null } {
  const changes: AlbumChange[] = [];
  for (const r of rows) {
    if (r.object_path === currentPath) { if (!r.is_current) changes.push({ id: r.id, is_current: true }); continue; }
    if (r.is_current) changes.push(currentPath ? { id: r.id, is_current: false, visibility: 'public' } : { id: r.id, is_current: false, visibility: 'private' });
  }
  return { changes, add: currentPath && !rows.some((r) => r.object_path === currentPath) ? currentPath : null };
}

export type DeleteCheck = { ok: true; removeFile: boolean } | { ok: false; reason: string };
/** Whether the owner may delete one album picture, and whether its file goes too. */
export function albumDeleteCheck(row: { user_id: string; bucket: string; object_path: string; is_current: boolean } | null, userId: string, inUse: boolean, inCommunityPost: boolean): DeleteCheck {
  if (!row || row.user_id !== userId) return { ok: false, reason: 'Picture not found.' };
  if (row.bucket !== 'avatars' && row.bucket !== 'listing-images') return { ok: false, reason: 'This picture is managed from its own editor.' };
  if (row.is_current || inUse) return { ok: false, reason: 'This picture is in use now. Change or remove it first, then delete it here.' };
  // A file is removed only from the member's own folder, and never while one of their Community posts still shows it.
  return { ok: true, removeFile: row.object_path.startsWith(`${userId}/`) && !row.object_path.includes('..') && !inCommunityPost };
}
