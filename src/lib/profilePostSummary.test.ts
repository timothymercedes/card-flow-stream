import { describe, expect, it } from 'vitest';
import { profilePostSummary } from './profilePostSummary';

describe('profile includes community feed posts', () => {
  it('counts a text-only feed post when there are no personal journal posts', () => {
    expect(profilePostSummary([], [{ id: '0f1319bf-c6bb-4350-9712-3089a8b71f94' }], [], false)).toEqual({ count: 1, empty: false });
  });
  it('counts community posts without showing a no-posts state', () => {
    expect(profilePostSummary([], [], [{ id: 'community-post' }], false)).toEqual({ count: 1, empty: false });
  });
  it('does not present a failed feed read as zero posts', () => {
    expect(profilePostSummary([], [], [], true)).toEqual({ count: null, empty: false });
    expect(profilePostSummary([], [], [], false)).toEqual({ count: 0, empty: true });
  });
});