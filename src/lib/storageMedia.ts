import { personalPreviewEnabled } from './personalProfilePreview';
import { storageObjectPath } from './securityMediaPolicy';
export const DELIVERY_BUCKETS = ['avatars','listing-images','personal-profile-media','order-snapshots','review-photos','show-banners','tutorials','tutorial-videos','vault-images'] as const;
export type StorageRef = { bucket: string; path: string };
/** Legacy URLs are references, never capabilities. Only this project's configured origin is accepted. */
export function storageRef(value: string, origin: string): StorageRef | null {
 try {
  const decoded=decodeURIComponent(value.split(/[?#]/)[0]!);
  if(decoded.split('/').some(part=>part==='.'||part==='..')||/[\\\u0000-\u001f]/.test(decoded))return null;
  const url = new URL(value, origin);
  if (url.origin !== new URL(origin).origin) return null;
  const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([a-z0-9-]+)\/(.+)$/);
  if (!match || !(DELIVERY_BUCKETS as readonly string[]).includes(match[1]!)) return null;
  const path = storageObjectPath(decodeURIComponent(match[2]!), match[1]!);
  return path ? { bucket: match[1]!, path } : null;
 } catch { return null; }
}
export function storageDeliveryReference(value: string, origin: string) {
 const ref = storageRef(value, origin);
 return ref ? `/api/storage-media?bucket=${ref.bucket}&path=${encodeURIComponent(ref.path)}` : null;
}
export function recordMediaReference(kind: 'vault'|'order'|'archive', id: string, slot = 'image_url') {
 return `/api/storage-media?kind=${kind}&id=${encodeURIComponent(id)}&slot=${encodeURIComponent(slot)}`;
}
export function orderParticipant(viewer: string | null, order: {buyer_id: string|null;seller_id:string|null}) {
 return !!viewer && [order.buyer_id,order.seller_id].includes(viewer);
}
export function requestedRange(header: string|null, size: number): {start:number;end:number}|null|false {
 if (!header) return null;
 const m=header.match(/^bytes=(\d*)-(\d*)$/);
 if (!m || (!m[1]&&!m[2])) return false;
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
 const end=m[1]?(m[2]?Math.min(Number(m[2]),size-1):size-1):size-1;
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&start<size ? {start,end}:false;
}

/**
 * Smaller copies of a picture for small places on the page (profile circles, cards, lists). The storage service
 * makes them from the original on request; the original file is never changed and is still what a large view gets.
 * Set to false to hand out originals everywhere again.
 */
export const SIZED_PICTURES = true;
/**
 * Where smaller copies may be handed out. They stay off on the published site until the Owner confirms what
 * resizing costs (Dec 20 2026); previews and local development use them. The published site keeps originals.
 */
export function smallerPicturesAllowed(hostname: string | null | undefined): boolean {
 const host = (hostname ?? '').toLowerCase();
 return SIZED_PICTURES && (host === 'localhost' || host === '127.0.0.1' || personalPreviewEnabled(false, host));
}
export const PICTURE_WIDTHS = [96, 240, 480] as const;
/** The requested width when it is one of the offered ones, else null (the original is served). */
export function sizedWidth(value: string | null | undefined): number | null {
 const n = Number(value);
 return value && (PICTURE_WIDTHS as readonly number[]).includes(n) ? n : null;
}
/** Only still pictures are resized; animations, videos and unknown files are always delivered as stored. */
export function sizablePath(path: string) { return /\.(?:jpe?g|png|webp)$/i.test(path.split(/[?#]/)[0] ?? ''); }
/**
 * The smallest offered width that still looks sharp in a box of this size on this screen, or null for the
 * original. The longer side is used with half as much again, so a wide picture cropped into a square stays sharp.
 */
export function pictureWidthFor(boxWidth: number, boxHeight: number, pixelRatio: number): number | null {
 const side = Math.max(boxWidth, boxHeight);
 if (!SIZED_PICTURES || !Number.isFinite(side) || side <= 0) return null;
 const needed = side * Math.min(Math.max(pixelRatio || 1, 1), 3) * 1.5;
 return PICTURE_WIDTHS.find((w) => w >= needed) ?? null;
}
/** The same delivery reference asking for a smaller copy. Anything that is not a resizable stored picture is returned unchanged. */
export function sizedReference(reference: string, width: number | null) {
 if (!width || !reference.startsWith('/api/storage-media?')) return reference;
 const q = new URLSearchParams(reference.slice(reference.indexOf('?') + 1));
 const path = q.get('path');
 if (q.get('kind') === 'archive' || q.has('w') || (path !== null && !sizablePath(path))) return reference;
 return `${reference}&w=${width}`;
}
