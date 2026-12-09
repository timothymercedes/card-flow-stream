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
