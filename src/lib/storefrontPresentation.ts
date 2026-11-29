import { getListingPriceDisplay, type ListingLike } from './listingDisplay';

/** One commerce URL; /store/:username remains an incoming redirect alias. */
export function storefrontPath(username: string) { return `/seller/${encodeURIComponent(username)}`; }
export function storeOwnerControls(viewer: string | undefined, seller: string | undefined, buyerPreview: boolean) {
  return !!viewer && !!seller && viewer === seller && !buyerPreview;
}
export function featuredStoreListings<T extends { id: string }>(listings: T[], ids: string[]) {
  return [...new Set(ids)].slice(0, 6).flatMap(id => {
    const item = listings.find(l => l.id === id);
    return item ? [item] : [];
  });
}
export function storefrontKindMatches(l: ListingLike, kind: string) {
  if (kind === 'auction') return !!l.is_auction || l.listing_type === 'auction';
  if (kind === 'offer') return !!l.accepts_offers || l.listing_type === 'offer';
  if (kind === 'buy_now') return l.listing_type === 'buy_now' || l.buy_now_price != null;
  return true;
}
export const storefrontPrice = (l: ListingLike) => getListingPriceDisplay(l).amount;
export const STORE_BANNER_BUCKET = 'listing-images';
export function brandingImageExtension(file: { type: string; size: number }) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose an image up to 5 MB.');
  const types: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const ext = types[file.type];
  if (!ext) throw new Error('Choose a JPG, PNG or WebP image.');
  return ext;
}
export function storefrontSocialUrl(platform: string, value: string) {
  const v = value.trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return null;
  const origins: Record<string, string> = { instagram: 'https://www.instagram.com/', twitter: 'https://x.com/', tiktok: 'https://www.tiktok.com/@', youtube: 'https://www.youtube.com/@' };
  const candidate = /^https?:\/\//i.test(v) ? v : origins[platform] ? origins[platform] + v.replace(/^@/, '') : `https://${v}`;
  try { const u = new URL(candidate); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}