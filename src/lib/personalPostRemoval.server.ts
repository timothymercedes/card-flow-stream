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
