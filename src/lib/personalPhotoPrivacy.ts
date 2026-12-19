import { z } from 'zod';
export { canSeePhoto } from './personalProfileAudience';

export const photoPrivacy = z.enum(['inherit', 'public', 'only_me']);
export const photoPrivacyInput = z.object({ id: z.string().uuid(), photo_visibility: photoPrivacy }).strict();
export const PHOTO_PRIVACY_SETUP = 'Photo privacy saving needs the reviewed private-photo migration. Nothing has been changed.';

export function normalizedPhotoVisibility(value: unknown) {
  return photoPrivacy.safeParse(value).success ? value as z.infer<typeof photoPrivacy> : null;
}

/** Effective per-photo privacy for a stored media row, read with select('*') so the
 * query never names a column the live database may not have yet. Column absent ⇒
 * 'inherit' (no narrower setting can exist, so the post audience applies); column
 * present with an unknown value ⇒ 'only_me' (fail closed). */
export function effectivePhotoVisibility(row: object): z.infer<typeof photoPrivacy> {
  if (!('photo_visibility' in row)) return 'inherit';
  return normalizedPhotoVisibility((row as { photo_visibility: unknown }).photo_visibility) ?? 'only_me';
}

/** Authorized profile pictures and images with a loaded parent belong in Photos. */
export function profilePhotos<M extends { id: string; slot: string; kind: string; post_id: string | null }>(media: M[], posts: { id: string }[]) {
  const parents = new Set(posts.map(p => p.id));
  const seen = new Set<string>();
  return media.filter(m => m.kind === 'image' && ((m.slot === 'avatar' || /^cover[0-2]$/.test(m.slot)) && !m.post_id || m.slot === 'post' && !!m.post_id && parents.has(m.post_id)) && !seen.has(m.id) && !!seen.add(m.id));
}