import { z } from 'zod';
export { canSeePhoto } from './personalProfileAudience';

export const photoPrivacy = z.enum(['inherit', 'public', 'only_me']);
export const photoPrivacyInput = z.object({ id: z.string().uuid(), photo_visibility: photoPrivacy }).strict();
export const PHOTO_PRIVACY_SETUP = 'Photo privacy saving needs the reviewed private-photo migration. Nothing has been changed.';

export function normalizedPhotoVisibility(value: unknown) {
  return photoPrivacy.safeParse(value).success ? value as z.infer<typeof photoPrivacy> : null;
}

/** Only actual post images with a currently loaded parent belong in Photos. */
export function profilePhotos<M extends { id: string; slot: string; kind: string; post_id: string | null }>(media: M[], posts: { id: string }[]) {
  const parents = new Set(posts.map(p => p.id));
  const seen = new Set<string>();
  return media.filter(m => m.kind === 'image' && m.slot === 'post' && !!m.post_id && parents.has(m.post_id) && !seen.has(m.id) && !!seen.add(m.id));
}