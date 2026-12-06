import { describe, expect, it } from 'vitest';
import { profileActivitySeries } from './profileAnalytics';

describe('profile owner analytics', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  it('counts only real events inside the chosen period, per day', () => {
    const series = profileActivitySeries(['2026-12-06T11:00:00Z', '2026-12-06T01:00:00Z', '2026-12-04T13:00:00Z', '2026-11-01T00:00:00Z'], 7, now);
    expect(series).toHaveLength(7);
    expect(series.at(-1)).toBe(2);
    expect(series.at(-2)).toBe(1);
    expect(series.reduce((a, b) => a + b, 0)).toBe(3);
  });
  it('never invents activity: no events means all zeros, and future or invalid dates are ignored', () => {
    expect(profileActivitySeries([], 30, now).every(n => n === 0)).toBe(true);
    expect(profileActivitySeries(['2026-12-07T12:00:00Z', 'not-a-date'], 7, now).every(n => n === 0)).toBe(true);
  });
});
