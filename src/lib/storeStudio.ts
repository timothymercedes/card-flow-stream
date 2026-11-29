import { storefrontSocialUrl } from './storefrontPresentation';
import { z } from 'zod';
export const STORE_SECTIONS = ['Shop','Trade','Live','Reviews','Sold','About'] as const;
export function isActiveFeaturedListing(row:{auction_status?:string|null;is_auction?:boolean|null;listing_type?:string|null;auction_ends_at?:string|null},now:number) {
  if(row.auction_status!=='active')return false;
  return !(row.is_auction||row.listing_type==='auction') || !!row.auction_ends_at && Date.parse(row.auction_ends_at)>now;
}
export type StoreSection = typeof STORE_SECTIONS[number];
export function moveStoreSection(order: StoreSection[], section: StoreSection, delta: -1|1): StoreSection[] {
  const index=order.indexOf(section), destination=index+delta;
  // Product discovery stays first; all six commerce destinations remain available.
  if(section==='Shop'||index<1||destination<1||destination>=order.length)return order;
  const next=[...order], neighbor=next[destination];if(!neighbor)return order;
  next[index]=neighbor;next[destination]=section;return next;
}
export const STORE_ACCENT_PALETTE = [
  { id: 'mint', label: 'Mint', value: '#10b981' },
  { id: 'emerald', label: 'Emerald', value: '#059669' },
  { id: 'charcoal', label: 'Charcoal', value: '#334155' },
  { id: 'paper', label: 'Paper', value: '#d6d3d1' },
  { id: 'amber', label: 'Amber', value: '#f59e0b' },
  { id: 'iris', label: 'Iris', value: '#6366f1' },
] as const;
export function isSafeStoreAccent(value: string) {
  return STORE_ACCENT_PALETTE.some(color => color.value.toLowerCase() === value.toLowerCase());
}
export function storeAccentContrast(value: string) {
  const hex = value.replace('#', '');
  const channels = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = .2126 * r + .7152 * g + .0722 * b;
  const light = (1.05) / (luminance + .05);
  const dark = (luminance + .05) / .05;
  return Math.max(light, dark);
}
export const storeSaveInput=z.object({
  bio:z.string().max(280).nullable(),accent_color:z.string().regex(/^#[0-9a-f]{6}$/i),
  social_links:z.record(z.string(),z.string().max(2048)),featured_listing_ids:z.array(z.string().uuid()).max(6),
  store_logo_url:z.string().url().nullable().optional(),banner_url:z.string().url().nullable().optional(),
  shop_name:z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_ -]+$/).optional(),
}).strict();
export function assertOwnedStoreImage(value:string|null|undefined, prefix:string) {
  if(value==null)return;
  const url=new URL(value);
  if(url.search||url.hash||!value.startsWith(prefix)||!/^[a-z-]+[0-9a-f-]+\.jpg$/i.test(value.slice(prefix.length)))throw new Error('Store image must use the authenticated owner’s scoped branding upload.');
}
export type StoreBrandDraft = {title:string;bio:string;accent:string;social:Record<string,string>;featuredIds:string[];showFeatured:boolean;sectionOrder:'featured-first'|'inventory-first';spacing:number};
export function storeBrandingPatch(draft:StoreBrandDraft,eligibleIds:string[]) {
  if(draft.bio.length>280)throw new Error('Store description must be 280 characters or fewer.');
  if(!isSafeStoreAccent(draft.accent))throw new Error('Choose an accent from the accessible store palette.');
  const social:Record<string,string>={};
  for(const [platform,value]of Object.entries(draft.social)){
    if(!['website','instagram','twitter','tiktok','youtube'].includes(platform))throw new Error('Unsupported store social link.');
    if(!value.trim())continue;const url=storefrontSocialUrl(platform,value);if(!url)throw new Error(`Check your ${platform} link.`);social[platform]=url;
  }
  const ids=[...new Set(draft.featuredIds)];
  if(ids.length>6)throw new Error('Choose up to six featured listings.');
  if(ids.some(id=>!eligibleIds.includes(id)))throw new Error('A featured listing is no longer eligible. Refresh your store.');
  return {bio:draft.bio||null,accent_color:draft.accent,social_links:social,featured_listing_ids:ids};
}
export function assertStoreReadback(expected:Record<string,unknown>,actual:Record<string,unknown>|null){
  if(!actual)throw new Error('Store branding could not be read back.');
  const equal=(a:unknown,b:unknown):boolean=>{
    if(a===b)return true;
    if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
    if(a&&b&&typeof a==='object'&&typeof b==='object'){const x=a as Record<string,unknown>,y=b as Record<string,unknown>;return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>equal(x[k],y[k]));}return false;
  };
  if(Object.entries(expected).some(([key,value])=>!equal(value,actual[key])))throw new Error('Saved store branding could not be verified.');
}