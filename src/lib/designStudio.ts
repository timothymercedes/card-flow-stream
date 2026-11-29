import { storefrontPath } from './storefrontPresentation';
export type Crop = { x: number; y: number; zoom: number };
export type HeaderLayout = 'classic' | 'centered' | 'compact';
export const DEFAULT_CROP: Crop = { x: 50, y: 50, zoom: 1 };
export function isVerticalFocalOnly(previous:Crop,next:Crop) { return previous.x===next.x && previous.zoom===next.zoom; }
export function personalHeaderPreset(layout: HeaderLayout) {
  return layout==='compact'?{coverHeight:180,overlap:24,position:'left'}:layout==='centered'?{coverHeight:360,overlap:56,position:'center'}:{coverHeight:330,overlap:48,position:'left'};
}
export function personalHeaderGeometry(layout:HeaderLayout,phone:boolean,height:number,overlap:number,size:string) {
  const width=size==='large'?120:size==='small'?64:96;
  return {height:phone?Math.min(height,layout==='compact'?160:225):height,avatarWidth:phone?Math.min(width,88):width,overlap:Math.min(Math.max(overlap,0),phone?44:64)};
}
export const clamp = (v: number, min = 0, max = 100) => Math.min(max, Math.max(min, v));
export function cropRectangle(width: number, height: number, ratio: number, crop: Crop) {
  const zoom = clamp(crop.zoom, 1, 4);
  const w = Math.min(width, height * ratio) / zoom;
  const h = w / ratio;
  return { x: (width - w) * clamp(crop.x) / 100, y: (height - h) * clamp(crop.y) / 100, width: w, height: h };
}
export function dragCrop(start: Crop, dx: number, dy: number, width: number, height: number): Crop {
  return { ...start, x: clamp(start.x - dx / Math.max(1, width) * 100), y: clamp(start.y - dy / Math.max(1, height) * 100) };
}
export async function croppedImageFile(src: string, crop: Crop, ratio: number, name: string, outputWidth = 1600) {
  const image = new Image(); image.crossOrigin = 'anonymous'; image.src = src;
  await image.decode();
  const box = cropRectangle(image.naturalWidth, image.naturalHeight, ratio, crop);
  const canvas = document.createElement('canvas'); canvas.width = outputWidth; canvas.height = Math.round(outputWidth / ratio);
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Image editing is unavailable in this browser.');
  ctx.drawImage(image, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image export failed.')), 'image/jpeg', .92));
  return new File([blob], name + '.jpg', { type: 'image/jpeg' });
}
export function existingPersonalLook(layout: HeaderLayout, coverPosition: number) {
  return { profile_layout: layout, profile_cover_position: clamp(coverPosition) };
}
export function canonicalStoreUrl(username: string) { return `https://pullbidlive.com${storefrontPath(username)}`; }
export function safePrintText(value: string) { return value.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c] ?? c); }