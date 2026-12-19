import { describe, expect, it } from 'vitest';
import { parseBroadcastStats } from '@/lib/broadcastStats';

describe('saved broadcast viewer figures', () => {
  it('shows saved figures exactly', () => {
    expect(parseBroadcastStats({ recorded: true, unique_viewers: 40, peak_viewers: 18, guests: 3 })).toEqual({ viewers: 40, peakViewers: 18, guests: 3 });
  });
  it('shows a real zero for a recorded broadcast nobody watched', () => {
    expect(parseBroadcastStats({ recorded: true, unique_viewers: 0, peak_viewers: 0, guests: 0 })).toEqual({ viewers: 0, peakViewers: 0, guests: 0 });
  });
  it('keeps a broadcast from before recording began unrecorded, never zero', () => {
    expect(parseBroadcastStats({ recorded: false })).toEqual({ viewers: null, peakViewers: null, guests: null });
  });
  it('keeps a refused or failed read unrecorded', () => {
    expect(parseBroadcastStats(null)).toEqual({ viewers: null, peakViewers: null, guests: null });
    expect(parseBroadcastStats({ recorded: true, unique_viewers: 5, peak_viewers: 2, guests: 0 }, true)).toEqual({ viewers: null, peakViewers: null, guests: null });
  });
  it('does not trust an answer where more watched at once than watched at all', () => {
    expect(parseBroadcastStats({ recorded: true, unique_viewers: 2, peak_viewers: 9, guests: 1 })).toEqual({ viewers: null, peakViewers: null, guests: 1 });
  });
  it('refuses negative, fractional and text figures', () => {
    expect(parseBroadcastStats({ recorded: true, unique_viewers: -1, peak_viewers: 0, guests: 0 }).viewers).toBeNull();
    expect(parseBroadcastStats({ recorded: true, unique_viewers: '4', peak_viewers: 1.5, guests: 0 }).viewers).toBeNull();
  });
});
