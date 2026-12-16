import { describe, it, expect } from 'vitest';
import { canonicalStoreUrl, cropRectangle, DEFAULT_CROP, dragCrop, existingPersonalLook, personalHeaderPreset,personalHeaderGeometry,isVerticalFocalOnly } from './designStudio';
import { buildSharePath } from './shareEntity';

describe('owner design studio geometry and boundaries', () => {
  it('allows saved vertical focal edits without misclassifying image/zoom changes as persisted',()=>{expect(isVerticalFocalOnly(DEFAULT_CROP,{x:50,y:70,zoom:1})).toBe(true);expect(isVerticalFocalOnly(DEFAULT_CROP,{x:60,y:70,zoom:1})).toBe(false);expect(isVerticalFocalOnly(DEFAULT_CROP,{x:50,y:70,zoom:2})).toBe(false);});
  it('coordinates header presets without changing store or contact data',()=>{
    expect(personalHeaderPreset('classic')).toEqual({coverHeight:330,overlap:48,position:'left'});
    expect(personalHeaderPreset('centered')).toEqual({coverHeight:360,overlap:56,position:'center'});
    expect(personalHeaderPreset('compact')).toEqual({coverHeight:180,overlap:24,position:'left'});
  });
  it('bounds phone avatar width, overlap and compact header height',()=>expect(personalHeaderGeometry('compact',true,180,64,'large')).toEqual({height:160,avatarWidth:104,overlap:48}));
  it('preserves desktop composition dimensions',()=>expect(personalHeaderGeometry('centered',false,360,56,'medium')).toEqual({height:360,avatarWidth:136,overlap:56}));
  it('exports the exact centered square crop', () => expect(cropRectangle(1600, 900, 1, DEFAULT_CROP)).toEqual({ x:350, y:0, width:900, height:900 }));
  it('zooms without escaping image bounds and moves focal point', () => {
    expect(cropRectangle(1600,900,1,{x:100,y:100,zoom:2})).toEqual({x:1150,y:450,width:450,height:450});
    expect(dragCrop(DEFAULT_CROP, 30, -20, 300, 200)).toEqual({x:40,y:60,zoom:1});
    expect(dragCrop(DEFAULT_CROP, 3000, -2000, 300,200)).toEqual({x:0,y:100,zoom:1});
  });
  it('persists only existing personal layout and focal fields, never store or contact fields', () => expect(existingPersonalLook('centered',75)).toEqual({profile_layout:'centered',profile_cover_position:75}));
  it('maps the store QR to the actual owner store canonical, never social identity or alias', () => {
    expect(canonicalStoreUrl('owner.one')).toBe('https://pullbidlive.com/seller/owner.one');
    expect(canonicalStoreUrl('owner.one')).toBe('https://pullbidlive.com'+buildSharePath({kind:'storefront',username:'owner.one'}));
    expect(canonicalStoreUrl('other')).not.toBe(canonicalStoreUrl('owner.one'));
  });
});