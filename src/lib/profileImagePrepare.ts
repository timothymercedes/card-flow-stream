// Browser-side preparation of a picture a member picks for their profile, cover or store.
// Phone cameras produce pictures above the stored-image limits; those are shrunk here instead of refused.
import { fitWithin } from './storyUpload';
import { PROFILE_IMAGE_MAX_BYTES, validateProfileImage } from './profileImageValidation';

export const PROFILE_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
export const PROFILE_SOURCE_MAX_SIDE = 2560;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Why a picked file can never be used, or null when it can be opened. */
export function profileSourceProblem(type: string, size: number): string | null {
  if (!TYPES.includes(type)) return 'Choose a JPG, PNG or WebP picture.';
  if (size > PROFILE_SOURCE_MAX_BYTES) return 'That picture is larger than 40 MB. Choose a smaller one.';
  return null;
}

/** True when the picked picture is above what the editor keeps, so it is shrunk before editing. */
export function profileSourceNeedsShrink(size: number, width: number, height: number) {
  return size > PROFILE_IMAGE_MAX_BYTES || width > PROFILE_SOURCE_MAX_SIDE || height > PROFILE_SOURCE_MAX_SIDE;
}

/** Returns a picture the editor can use: the original when it is small enough, otherwise a shrunk JPEG. */
export async function prepareProfileImage(file: File): Promise<File> {
  const problem = profileSourceProblem(file.type, file.size);
  if (problem) throw new Error(problem);
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) throw new Error('This picture cannot be opened. Choose another one.');
  let ready = file;
  try {
    if (profileSourceNeedsShrink(file.size, bitmap.width, bitmap.height)) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, PROFILE_SOURCE_MAX_SIDE);
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx || !width) throw new Error('Picture editing is unavailable in this browser.');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.9));
      if (!blob) throw new Error('This picture could not be prepared. Choose another one.');
      ready = new File([blob], 'picture.jpg', { type: 'image/jpeg' });
    }
  } finally { bitmap.close(); }
  await validateProfileImage(ready);
  return ready;
}
