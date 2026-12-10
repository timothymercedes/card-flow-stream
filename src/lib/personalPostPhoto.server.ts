import { MAX_POST_PHOTOS, MAX_POST_PHOTO_BYTES, postPhotoPathOwned, type PersonalPhotoPostInput } from './personalPostPhoto';
import { sniffImageMime } from './feedPhoto';
import type { StoryVerdict } from './storyPublish';

// A profile post with photos. Every photo is read back from storage and checked before the post is
// saved or the photo attached, so nothing unchecked is ever shown; a refused photo is removed.
export type PhotoPostPorts = {
  /** The stored bytes of an upload, or null when it is missing. */
  download(path: string): Promise<Uint8Array | null>;
  discard(paths: string[]): Promise<void>;
  check(mime: string, bytes: Uint8Array): Promise<StoryVerdict>;
  /** True when any of these uploads is already attached somewhere. */
  attached(paths: string[]): Promise<boolean>;
  /** How many photos the caller's own post holds; null when the post is not theirs. */
  photosOn(postId: string): Promise<number | null>;
  savePost(fields: { caption: string; audience: string; collectible_id: string | null }, id?: string): Promise<string>;
  /** Attaches every photo in one step: all of them or none. */
  attach(postId: string, paths: string[]): Promise<boolean>;
  /** Roll back only this attempt's new photo bindings, never existing photos. */
  detach(postId: string, paths: string[]): Promise<boolean>;
  removePost(id: string): Promise<void>;
};
export type PhotoPostResult = { ok: true; id: string } | { ok: false; reason: string };

export async function publishPhotoPost(ports: PhotoPostPorts, userId: string, data: PersonalPhotoPostInput): Promise<PhotoPostResult> {
  const paths = [...new Set(data.paths)];
  if (!paths.length || !paths.every(p => postPhotoPathOwned(p, userId))) throw new Error('Upload not found');
  // An upload already attached to a post or profile slot is never re-used (and never removed here).
  if (await ports.attached(paths)) throw new Error('Upload not found');
  const refuse = async (reason: string): Promise<PhotoPostResult> => { await ports.discard(paths); return { ok: false, reason }; };
  if (data.id) {
    const held = await ports.photosOn(data.id);
    if (held === null) return refuse('That post could not be found.');
    if (held + paths.length > MAX_POST_PHOTOS) return refuse(`A post can hold up to ${MAX_POST_PHOTOS} photos.`);
  }
  for (const path of paths) {
    const bytes = await ports.download(path);
    if (!bytes?.length) return refuse('A photo did not finish uploading. Nothing was posted — please try again.');
    if (bytes.length > MAX_POST_PHOTO_BYTES) return refuse('Each photo must be under 8 MB.');
    const mime = sniffImageMime(bytes);
    if (!mime) return refuse('Choose JPG, PNG or WebP photos.');
    const verdict = await ports.check(mime, bytes);
    if (verdict.status === 'rejected') return refuse(`A photo can't be posted: ${verdict.reason}.`);
    if (verdict.status !== 'approved') return refuse("We couldn't check your photo right now. Nothing was posted — please try again in a moment.");
  }
  const fields = { caption: data.caption, audience: data.audience, collectible_id: data.collectible_id };
  if (data.id) {
    if (!(await ports.attach(data.id, paths))) return refuse("Your photos couldn't be added. Nothing was changed — please try again.");
    try { await ports.savePost(fields, data.id); } catch {
      if (await ports.detach(data.id, paths)) return refuse("Your post changes couldn't be saved. Your new photos were not added — please try again.");
      return { ok: false, reason: "Your post changes couldn't be confirmed. Refresh the post before trying again." };
    }
    return { ok: true, id: data.id };
  }
  let id: string;
  try { id = await ports.savePost(fields); } catch { return refuse("Your post couldn't be saved. Please try again."); }
  if (!(await ports.attach(id, paths))) { await ports.removePost(id); return refuse("Your photos couldn't be added. Nothing was posted — please try again."); }
  return { ok: true, id };
}
