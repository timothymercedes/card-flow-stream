import { storefrontSocialUrl } from './storefrontPresentation';
export type StoreBrandDraft = {title:string;bio:string;accent:string;social:Record<string,string>;featuredIds:string[];showFeatured:boolean;sectionOrder:'featured-first'|'inventory-first';spacing:number};
export function storeBrandingPatch(draft:StoreBrandDraft,eligibleIds:string[]) {
  if(draft.bio.length>280)throw new Error('Store description must be 280 characters or fewer.');
  if(!/^#[0-9a-f]{6}$/i.test(draft.accent))throw new Error('Choose a valid store accent color.');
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