// Deleting a profile post keeps a staff-only copy (owner decision, Dec 10 2026).
// Photos are copied to a place members cannot reach before the database step removes the post,
// so a failure at any point leaves the post exactly as it was.
export type RemovalPorts = {
  /** True once the database delete step exists. */
  ready(): Promise<boolean>;
  /** Storage paths of the photos attached to the post. */
  photos(postId: string): Promise<string[]>;
  copy(from: string, to: string): Promise<boolean>;
  discard(paths: string[]): Promise<void>;
  /** Copies the post into the staff archive and deletes it, in one step. False when nothing was deleted. */
  archive(postId: string, moved: Record<string, string>): Promise<boolean>;
  /** Earlier behaviour for a post without photos, used only while the database step is absent. */
  eraseTextPost(postId: string): Promise<void>;
};
export type RemovalOutcome = 'removed' | 'not_ready' | 'failed';

export const RETAINED_PREFIX = 'retained';
/** Staff-only place for a deleted post's photo; its first folder is never a member id, so no member rule reaches it. */
export const retainedPhotoPath = (userId: string, postId: string, path: string) =>
  `${RETAINED_PREFIX}/${userId}/${postId}/${path.split('/').pop() || 'photo'}`;

export async function removePersonalPost(ports: RemovalPorts, userId: string, postId: string): Promise<RemovalOutcome> {
  const paths = await ports.photos(postId);
  if (!(await ports.ready())) {
    if (paths.length) return 'not_ready';
    await ports.eraseTextPost(postId);
    return 'removed';
  }
  const moved: Record<string, string> = {}, copies: string[] = [];
  for (const path of paths) {
    const to = retainedPhotoPath(userId, postId, path);
    if (!(await ports.copy(path, to))) { await ports.discard(copies); return 'failed'; }
    copies.push(to); moved[path] = to;
  }
  if (!(await ports.archive(postId, moved))) { await ports.discard(copies); return 'failed'; }
  await ports.discard(paths);
  return 'removed';
}
/** PostgREST / Postgres codes for "this function or table is not in the database yet". */
export const notInDatabase = (error: { code?: string } | null | undefined) =>
  !!error && ['PGRST202', 'PGRST205', '42883', '42P01'].includes(error.code ?? '');

// Removing one photo from a published post follows the same rule: a staff-only copy and a history
// record are made first, and the photo leaves the post only after both exist.
export type PhotoRemovalPorts = {
  /** The caller's own post photo, or null when it is not theirs or not a post photo. */
  photo(mediaId: string): Promise<{ postId: string; path: string } | null>;
  /** What the post would still hold without this photo. */
  remaining(postId: string, mediaId: string): Promise<{ media: number; words: boolean }>;
  copy(from: string, to: string): Promise<boolean>;
  discard(paths: string[]): Promise<void>;
  record(entry: { postId: string; mediaId: string; from: string; to: string; failed?: boolean }): Promise<boolean>;
  detach(mediaId: string): Promise<boolean>;
};
export type PhotoRemovalResult = { ok: true } | { ok: false; reason: string };
export const LAST_PHOTO_MESSAGE = 'This is the only thing in the post. Delete the post instead.';

export async function removePostPhoto(ports: PhotoRemovalPorts, userId: string, mediaId: string): Promise<PhotoRemovalResult> {
  const photo = await ports.photo(mediaId);
  if (!photo) return { ok: false, reason: 'That photo could not be found.' };
  const left = await ports.remaining(photo.postId, mediaId);
  if (!left.media && !left.words) return { ok: false, reason: LAST_PHOTO_MESSAGE };
  const to = retainedPhotoPath(userId, photo.postId, photo.path);
  const unchanged: PhotoRemovalResult = { ok: false, reason: 'The photo could not be removed. Nothing was changed — please try again.' };
  if (!(await ports.copy(photo.path, to))) return unchanged;
  const entry = { postId: photo.postId, mediaId, from: photo.path, to };
  if (!(await ports.record(entry))) { await ports.discard([to]); return unchanged; }
  if (!(await ports.detach(mediaId))) { await ports.record({ ...entry, failed: true }); await ports.discard([to]); return unchanged; }
  await ports.discard([photo.path]);
  return { ok: true };
}
