import { describe, expect, it } from 'vitest';
import { canonicalProfileUrl } from './profileSharing';

describe('profile sharing destination', () => {
  it('uses the production personal profile, never the storefront or preview origin', () => {
    expect(canonicalProfileUrl('Collector_123')).toBe('https://pullbidlive.com/@collector_123');
  });
  it('refuses paths, queries, tokens and external destinations as usernames', () => {
    for (const name of ['https://example.com', '../private', 'user?token=secret', 'name#post', 'user/name', '']) {
      expect(() => canonicalProfileUrl(name)).toThrow('Invalid profile username');
    }
  });
});