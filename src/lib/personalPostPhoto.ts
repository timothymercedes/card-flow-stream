import { candidateMediaPost } from './personalProfileCandidate';
import { z } from 'zod';

// Client-safe rules for photos on a personal profile post. Each photo is uploaded to the member's
// own private folder, where nobody can open it, and personalPostPhoto.server.ts checks it before
// the post is saved and the photo is attached.

export const POST_PHOTO_BUCKET = 'personal-profile-media';
export const MAX_POST_PHOTOS = 6;
export const MAX_POST_PHOTO_BYTES = 8 * 1024 * 1024;
export const POST_PHOTO_TYPES: Record<string, 'jpg' | 'png' | 'webp'> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const PATH = /^[0-9a-f-]{36}\/post-[0-9a-f-]{36}\.(jpg|png|webp)$/;

export function postPhotoPath(userId: string, fileId: string, extension: 'jpg' | 'png' | 'webp') {
  return `${userId}/post-${fileId}.${extension}`;
}
/** The upload must be a post photo inside the caller's own folder. */
export function postPhotoPathOwned(path: string, userId: string) {
  return PATH.test(path) && path.startsWith(`${userId}/`);
}
export const personalPhotoPostInput = candidateMediaPost.extend({
  paths: z.array(z.string().max(120).regex(PATH)).min(1).max(MAX_POST_PHOTOS),
}).strict();
export type PersonalPhotoPostInput = z.infer<typeof personalPhotoPostInput>;

/** Why the chosen files cannot be posted, or null when they are fine. */
export function postPhotoProblem(files: readonly { type: string; size: number }[], alreadyOnPost = 0): string | null {
  if (files.some(f => f.type.startsWith('video/'))) return 'Videos are posted as Reels. Use Add Reel on the Videos tab.';
  if (files.some(f => !POST_PHOTO_TYPES[f.type])) return 'Choose JPG, PNG or WebP photos.';
  if (files.some(f => f.size <= 0)) return 'One of those photos is empty.';
  if (files.some(f => f.size > MAX_POST_PHOTO_BYTES)) return 'Each photo must be under 8 MB.';
  if (files.length + alreadyOnPost > MAX_POST_PHOTOS) return `A post can hold up to ${MAX_POST_PHOTOS} photos.`;
  return null;
}
export const PHOTO_POST_DELETE_MESSAGE = "A post with photos can't be deleted yet. To hide it, edit the post and set who can see it to Only me.";
