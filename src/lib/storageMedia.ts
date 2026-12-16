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
