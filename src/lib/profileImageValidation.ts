export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export function validateImageEnvelope(type: string, size: number, bytes: Uint8Array) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type) || size < 12 || size > PROFILE_IMAGE_MAX_BYTES) throw new Error('Choose a JPG, PNG or WebP up to 5 MB.');
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
  const webp = ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  if (!(type === 'image/jpeg' && jpeg || type === 'image/png' && png || type === 'image/webp' && webp)) throw new Error('The file content does not match its image type.');
}
export function validateImageDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 128 || height < 128 || width > 8192 || height > 8192 || width * height > 32_000_000) throw new Error('Choose an image at least 128 × 128, at most 8192 pixels per side and 32 megapixels.');
}
export async function validateProfileImage(file: File) {
  validateImageEnvelope(file.type, file.size, new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This image cannot be decoded. Choose a valid image file.'); });
  try { validateImageDimensions(bitmap.width, bitmap.height); } finally { bitmap.close(); }
}
