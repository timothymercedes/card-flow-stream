import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PALETTES, STORE_SECTION_KEYS, TEMPLATES, applyPalette, applyTemplate, contrastRatio, keepEligible, lookStyle, moveSection, normalizeDraft, normalizeLook, ownedImage, shownColors } from './storeAppearance';

const PREFIX = 'https://x.supabase.co/storage/v1/object/public/listing-images/11111111-1111-1111-1111-111111111111/';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('store appearance', () => {
  it('treats a store with nothing saved as the standard storefront', () => {
    expect(normalizeLook({})).toBeNull(); expect(normalizeLook(null)).toBeNull(); expect(normalizeLook('x')).toBeNull();
  });
  it('offers the seven named palettes and each keeps text readable', () => {
    for (const name of ['Luxury Black & Gold', 'Modern Minimalist', 'Midnight Blue', 'Emerald Luxury', 'Clean White', 'Royal Purple', 'Bold & Colorful']) {
      const p = PALETTES.find(x => x.label === name); expect(p, name).toBeTruthy();
      expect(contrastRatio(p!.colors.text, p!.colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(shownColors(applyPalette(DEFAULT_LOOK, p!.id)).notes).toEqual([]);
    }
  });
  it('replaces unreadable text instead of publishing it', () => {
    const look = { ...DEFAULT_LOOK, colors: { ...DEFAULT_LOOK.colors, background: '#ffffff', text: '#fefefe' } };
    const shown = shownColors(look);
    expect(shown.colors.text).toBe('#111111'); expect(shown.notes.map(n => n.key)).toContain('text');
    expect(lookStyle(look)['--foreground']).toBe('#111111');
  });
  it('rejects values that are not real colours or choices', () => {
    const look = normalizeLook({ colors: { primary: 'red; background:url(x)', text: '#ABCDEF' }, font: 'comic', buttons: 'pill', banner: { height: 9000, focal: -4 }, spacing: 'x' })!;
    expect(look.colors.primary).toBe(DEFAULT_LOOK.colors.primary); expect(look.colors.text).toBe('#abcdef');
    expect(look.font).toBe('modern'); expect(look.buttons).toBe('pill'); expect(look.banner).toEqual({ height: 420, focal: 0 }); expect(look.spacing).toBe(20);
  });
  it('shows a background image only from the store owner\'s own uploads', () => {
    expect(ownedImage(PREFIX + 'store-bg-0a1b.jpg', PREFIX)).toBe(PREFIX + 'store-bg-0a1b.jpg');
    expect(ownedImage('https://evil.example/x.jpg', PREFIX)).toBeNull();
    expect(ownedImage(PREFIX + '../other/x.jpg', PREFIX)).toBeNull();
    expect(ownedImage(PREFIX + 'store-bg-0a1b.jpg?x=1', PREFIX)).toBeNull();
    const look = normalizeLook({ background: { style: 'image', image: 'https://evil.example/x.jpg' } }, PREFIX)!;
    expect(look.background).toMatchObject({ style: 'plain', image: null });
  });
  it('always keeps every section, in the saved order, hidden ones included', () => {
    const look = normalizeLook({ sections: [{ key: 'reviews', on: false }, { key: 'reviews', on: true }, { key: 'nope' }, { key: 'featured' }] })!;
    expect(look.sections.slice(0, 2)).toEqual([{ key: 'reviews', on: false }, { key: 'featured', on: true }]);
    expect(look.sections.map(s => s.key).sort()).toEqual([...STORE_SECTION_KEYS].sort());
  });
  it('reorders sections without losing any', () => {
    const moved = moveSection(DEFAULT_LOOK.sections, 0, 3);
    expect(moved[3]!.key).toBe(DEFAULT_LOOK.sections[0]!.key); expect(moved).toHaveLength(DEFAULT_LOOK.sections.length);
    expect(moveSection(DEFAULT_LOOK.sections, 0, 99)).toBe(DEFAULT_LOOK.sections);
  });
  it('keeps collections as references to listings and limits their size', () => {
    const look = normalizeLook({ collections: [{ id: 'c1', name: '  Grails  ', items: [A, A, 'not-an-id', B], cover: B }, { id: 'c1', name: 'Twin' }, { id: 'c2', name: '' }, { id: 'c3', name: 'Cover gone', items: [A], cover: B }] })!;
    expect(look.collections).toEqual([{ id: 'c1', name: 'Grails', items: [A, B], cover: B }, { id: 'c3', name: 'Cover gone', items: [A], cover: null }]);
  });
  it('a template changes the design but keeps words and collections', () => {
    const mine = { ...DEFAULT_LOOK, welcome: 'Hello', announcement: 'Sale', collections: [{ id: 'c1', name: 'Grails', items: [A], cover: null }] };
    for (const t of TEMPLATES) {
      const next = applyTemplate(mine, t.id);
      expect(next.welcome).toBe('Hello'); expect(next.announcement).toBe('Sale'); expect(next.collections).toEqual(mine.collections);
      expect(next.template).toBe(t.id); expect(normalizeLook(next)).toEqual(next);
      expect(shownColors(next).notes).toEqual([]);
    }
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(5);
  });
  it('drops featured picks and collection items that are no longer on sale', () => {
    const draft = normalizeDraft({ look: { collections: [{ id: 'c1', name: 'Grails', items: [A, B], cover: B }] }, identity: { featured: [A, B], bio: 'Hi' } })!;
    const kept = keepEligible(draft, [A]);
    expect(kept.identity.featured).toEqual([A]); expect(kept.look.collections[0]).toEqual({ id: 'c1', name: 'Grails', items: [A], cover: null });
  });
  it('limits featured products to six and words to their length', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i}`);
    const draft = normalizeDraft({ look: { welcome: 'w'.repeat(999) }, identity: { featured: ids, bio: 'b'.repeat(999), social: { instagram: '@me', myspace: 'x' } } })!;
    expect(draft.identity.featured).toHaveLength(6); expect(draft.identity.bio).toHaveLength(280); expect(draft.look.welcome).toHaveLength(240);
    expect(draft.identity.social).toEqual({ instagram: '@me' });
  });
});
