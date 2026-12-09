import { describe, expect, it } from 'vitest';
import { DEFAULT_DISCOVERY, discoveryAllowed, learnedDiscoveryTerms, matchesDiscoveryTerm, normalizeDiscovery } from './discoveryPreferences';
import { addViewed, normalizeHistory, setTracking } from './activityHistory';
describe('approved discovery controls', () => {
  const excluded = normalizeDiscovery({ exclusions: ['Pokémon', 'nike', 'politics', 'fashion', 'Mario Kart'] });
  it('excludes topics, brands, franchises, categories and products', () => {
    for (const text of ['Pokémon cards', 'Nike shoes', '#politics', 'Fashion accessories', 'Mario Kart game']) expect(discoveryAllowed(excluded, text)).toBe(false);
    expect(discoveryAllowed(excluded, 'Camera', ['fashion'])).toBe(false);
    expect(discoveryAllowed(excluded, 'Camera', ['photography'])).toBe(true);
  });
  it('intentional search can locate excluded content', () => {
    expect(discoveryAllowed(excluded, 'Nike shoes', [], true)).toBe(true);
  });
  it('disabling personalization stops learning but preserves explicit exclusions', () => {
    const off = { ...excluded, enabled: false };
    expect(learnedDiscoveryTerms(off, [{ title: 'Camera photography', at: 5 }])).toEqual([]);
    expect(discoveryAllowed(off, 'Nike shoes')).toBe(false);
  });
  it('reset ignores earlier activity without deleting viewing history', () => {
    const views = [{ title: 'Pokemon cards', at: 1 }, { title: 'Camera photography', at: 10 }];
    expect(learnedDiscoveryTerms({ ...DEFAULT_DISCOVERY, resetAt: 5 }, views)).toEqual(['camera', 'photography']);
    expect(views).toHaveLength(2);
  });
  it('turning learning off stops activity-based recommendations', () => {
    expect(learnedDiscoveryTerms({ ...DEFAULT_DISCOVERY, learning: false }, [{ title: 'Camera photography', at: 5 }])).toEqual([]);
  });
  it('matches words and phrases, not accidental substrings', () => {
    expect(matchesDiscoveryTerm('cart accessories', 'art')).toBe(false);
    expect(matchesDiscoveryTerm('Fine art prints', 'art')).toBe(true);
    expect(matchesDiscoveryTerm('#Mario_Kart', 'Mario Kart')).toBe(true);
  });
  it('keeps exclusions when views change or history is switched off', () => {
    const h = normalizeHistory({ discovery: excluded });
    expect(addViewed(h, { kind: 'product', id: '1', title: 'Camera', image: null }, 1).discovery).toEqual(excluded);
    expect(setTracking(h, false).discovery).toEqual(excluded);
  });
});

import { hidePost, isHiddenPost, unhidePost, MAX_HIDDEN_POSTS, DEFAULT_DISCOVERY as BASE, normalizeDiscovery as normalize } from './discoveryPreferences';
describe('hidden posts', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  it('hides a post once, privately, and can show it again', () => {
    const one = hidePost(hidePost(BASE, id(1)), id(1));
    expect(one.hidden).toEqual([id(1)]);
    expect(isHiddenPost(one, id(1))).toBe(true);
    expect(isHiddenPost(one, id(2))).toBe(false);
    expect(unhidePost(one, id(1)).hidden).toEqual([]);
    expect(one.exclusions).toEqual([]);
  });
  it('keeps the newest hidden posts within the limit and ignores malformed ids', () => {
    let p = BASE;
    for (let i = 0; i < MAX_HIDDEN_POSTS + 5; i++) p = hidePost(p, id(i));
    expect(p.hidden).toHaveLength(MAX_HIDDEN_POSTS);
    expect(p.hidden[0]).toBe(id(MAX_HIDDEN_POSTS + 4));
    expect(isHiddenPost(p, id(0))).toBe(false);
    expect(normalize({ hidden: ['not-an-id', 5, id(9)] }).hidden).toEqual([id(9)]);
    expect(normalize({}).hidden).toEqual([]);
  });
});
