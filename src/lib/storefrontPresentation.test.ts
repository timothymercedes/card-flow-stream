import { describe, it, expect } from 'vitest';
import { buildSharePath } from './shareEntity';
import { brandingImageExtension, featuredStoreListings, STORE_BANNER_BUCKET, storefrontKindMatches, storefrontPath, storefrontPrice, storeOwnerControls, storefrontSocialUrl } from './storefrontPresentation';

describe('storefront presentation rules', () => {
  it('shares the actual seller route, not its redirect alias', () => expect(buildSharePath({ kind: 'storefront', username: 'collector' })).toBe(storefrontPath('collector')));
  it('limits featured selections to six unique available listings in saved order', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ id: String(i) }));
    expect(featuredStoreListings(rows, ['2', '2', '1', '3', '4', '5', '6', '7']).map(l => l.id)).toEqual(['2', '1', '3', '4', '5', '6']);
    expect(featuredStoreListings(rows, ['foreign', '1']).map(l => l.id)).toEqual(['1']);
  });
  it('hides owner controls for guests, other members and buyer preview', () => {
    expect(storeOwnerControls('owner', 'owner', false)).toBe(true);
    for (const viewer of [undefined, 'visitor']) expect(storeOwnerControls(viewer, 'owner', false)).toBe(false);
    expect(storeOwnerControls('owner', 'owner', true)).toBe(false);
  });
  it('filters auction and offer type flags consistently', () => {
    expect(storefrontKindMatches({ listing_type: 'auction' }, 'auction')).toBe(true);
    expect(storefrontKindMatches({ listing_type: 'offer' }, 'offer')).toBe(true);
    expect(storefrontKindMatches({ listing_type: 'buy_now' }, 'auction')).toBe(false);
  });
  it('compares the same price displayed on auction and fixed-price cards', () => {
    expect(storefrontPrice({ is_auction: true, current_bid: 12, buy_now_price: 90 })).toBe(12);
    expect(storefrontPrice({ price: 20, buy_now_price: 25 })).toBe(20);
  });
  it('uses the existing reviewed public banner bucket with a 5 MB image limit', () => {
    expect(STORE_BANNER_BUCKET).toBe('listing-images');
    expect(brandingImageExtension({ type: 'image/webp', size: 5 * 1024 * 1024 })).toBe('webp');
    expect(() => brandingImageExtension({ type: 'image/webp', size: 5 * 1024 * 1024 + 1 })).toThrow();
    expect(() => brandingImageExtension({ type: 'image/svg+xml', size: 200 })).toThrow();
  });
  it('keeps social handles on their platform and rejects malformed links', () => {
    expect(storefrontSocialUrl('instagram', '@collector')).toBe('https://www.instagram.com/collector');
    expect(storefrontSocialUrl('website', 'https://')).toBeNull();
    expect(storefrontSocialUrl('website', 'javascript:alert(1)')).toBeNull();
    expect(storefrontSocialUrl('instagram', 'data:text/html,test')).toBeNull();
  });
});