import { describe, expect, it } from 'vitest';
import { AI_PRESENTATION_LABEL, galleryWithPresentation, mergePresentationCovers, presentationCover, presentationMap } from './listingPresentation';

const A = 'https://x.test/storage/v1/object/public/listing-images/u/front.jpg';
const B = 'https://x.test/storage/v1/object/public/listing-images/u/back.jpg';
const AI = 'https://x.test/storage/v1/object/public/vault-images/u/catalog-ai.png';
const base = { id: 'l1', image_url: A, back_image_url: B, presentation_image_url: AI };

describe('catalog-matched AI presentation covers', () => {
  it('reuses a secure existing cover only when two authentic item photos remain', () => {
    expect(presentationCover(base)).toEqual({ url: AI, label: AI_PRESENTATION_LABEL });
  });
  it('does not let a presentation cover substitute for either mandatory authentic photo', () => {
    expect(presentationCover({ ...base, back_image_url: null })).toBeNull();
    expect(presentationCover({ ...base, image_url: null })).toBeNull();
  });
  it('refuses insecure or unrelated cover URLs', () => {
    expect(presentationCover({ ...base, presentation_image_url: 'http://x.test/ai.png' })).toBeNull();
    expect(presentationCover({ ...base, presentation_image_url: null })).toBeNull();
  });
  it('keeps authentic photos first and adds the labelled cover separately', () => {
    expect(galleryWithPresentation(base)).toEqual({ entries: [A, B, AI], realCount: 2, coverIndex: 2 });
  });
  it('never attaches a cover to a different listing or mutates the original', () => {
    const original = { ...base, presentation_image_url: undefined };
    const merged = mergePresentationCovers([original], { other: AI });
    expect(merged[0]).toBe(original);
    expect(merged[0]?.presentation_image_url).toBeUndefined();
  });
  it('accepts only secure strings from the public projection', () => {
    expect(presentationMap([{ listing_id: 'a', image_url: AI }, { listing_id: 'b', image_url: 'http://bad' }, { listing_id: 'c', image_url: 4 }])).toEqual({ a: AI });
  });
});
