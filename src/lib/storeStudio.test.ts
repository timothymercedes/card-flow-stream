import {describe,it,expect} from 'vitest';
import {storeBrandingPatch,assertStoreReadback,STORE_SECTIONS,STORE_ACCENT_PALETTE,moveStoreSection,isActiveFeaturedListing,isSafeStoreAccent,storeAccentContrast,type StoreBrandDraft} from './storeStudio';
import {existingPersonalLook} from './designStudio';
const draft:StoreBrandDraft={title:'My store',bio:'Cards for collectors',accent:'#10b981',social:{website:'https://example.org'},featuredIds:['a'],showFeatured:true,sectionOrder:'featured-first',spacing:20};
describe('independent store studio persistence contract',()=>{
 it('features only active listings, not drafts, scheduled, ended or unknown state',()=>{for(const auction_status of ['draft','scheduled','ended','cancelled',undefined])expect(isActiveFeaturedListing({auction_status},1000)).toBe(false);expect(isActiveFeaturedListing({auction_status:'active'},1000)).toBe(true);});
 it('refuses ended auctions even when their recorded status is still active',()=>{expect(isActiveFeaturedListing({auction_status:'active',is_auction:true,auction_ends_at:'2026-11-29T07:00:00Z'},Date.parse('2026-11-29T08:00:00Z'))).toBe(false);expect(isActiveFeaturedListing({auction_status:'active',is_auction:true,auction_ends_at:'2026-11-29T09:00:00Z'},Date.parse('2026-11-29T08:00:00Z'))).toBe(true);});
 it('keeps Shop primary when sections are arranged',()=>{const initial=[...STORE_SECTIONS];expect(moveStoreSection(initial,'Shop',1)).toEqual(initial);expect(moveStoreSection(initial,'Trade',-1)).toEqual(initial);});
 it('arranges all six sections without losing any destinations',()=>{const arranged=moveStoreSection([...STORE_SECTIONS],'Live',-1);expect(arranged).toEqual(['Shop','Live','Trade','Reviews','Sold','About']);expect([...arranged].sort()).toEqual([...STORE_SECTIONS].sort());});
 it('writes only existing store branding fields, never personal identity/media/layout',()=>expect(storeBrandingPatch(draft,['a'])).toEqual({bio:'Cards for collectors',accent_color:'#10b981',social_links:{website:'https://example.org/'},featured_listing_ids:['a']}));
 it('preserves both domains in a bidirectional save simulation',()=>{
  const personal={display_name:'Personal',bio:'Private social bio',media:['private-cover']};
  const account={store_logo_url:'store-logo',banner_url:'store-banner',profile_layout:'classic',profile_cover_position:20,...storeBrandingPatch(draft,['a'])};
  Object.assign(account,existingPersonalLook('centered',70));expect(account.banner_url).toBe('store-banner');expect(account.bio).toBe('Cards for collectors');
  Object.assign(account,storeBrandingPatch({...draft,bio:'New store bio'},['a']));expect(account.profile_layout).toBe('centered');expect(account.profile_cover_position).toBe(70);expect(personal).toEqual({display_name:'Personal',bio:'Private social bio',media:['private-cover']});
 });
 it('rejects another-owner or unavailable featured listing',()=>expect(()=>storeBrandingPatch({...draft,featuredIds:['other-owner']},['a'])).toThrow('eligible'));
 it('rejects more than six featured listings',()=>expect(()=>storeBrandingPatch({...draft,featuredIds:['1','2','3','4','5','6','7']},['1','2','3','4','5','6','7'])).toThrow('six'));
 it('preserves seller-selected featured order',()=>expect(storeBrandingPatch({...draft,featuredIds:['b','a']},['a','b']).featured_listing_ids).toEqual(['b','a']));
 it('rejects unsafe social links',()=>expect(()=>storeBrandingPatch({...draft,social:{website:'javascript:alert(1)'}},['a'])).toThrow('link'));
 it('requires exact readback for every saved field',()=>{const patch=storeBrandingPatch(draft,['a']);expect(()=>assertStoreReadback(patch,{...patch,accent_color:'#000000'})).toThrow('verified');expect(()=>assertStoreReadback(patch,patch)).not.toThrow();});
 it('accepts only the explicit safe accent palette',()=>{expect(isSafeStoreAccent('#10B981')).toBe(true);expect(isSafeStoreAccent('#123456')).toBe(false);expect(()=>storeBrandingPatch({...draft,accent:'#123456'},['a'])).toThrow('accessible store palette');});
 it('provides a readable light or dark text pairing for every palette accent',()=>{for(const color of STORE_ACCENT_PALETTE)expect(storeAccentContrast(color.value),color.label).toBeGreaterThanOrEqual(4.5);});
});