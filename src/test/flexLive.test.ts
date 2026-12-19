import { describe, expect, it } from 'vitest';
import { FLEX_MAX_PARTICIPANTS, gridShape, gridTiles, railTile, spotlightTiles, tileInside, tilesOverlap } from '@/lib/flexGrid';
import { combineShoutOutFigures, countGuests, flexRecapText, statText, summarizePromotions, summarizeShoutOuts, NOT_RECORDED, type FlexSummary } from '@/lib/flexSummary';
import { mediaUpdateCaption, isShareableBucket, historyPublicUrl } from '@/lib/memberMediaShare';

const noOverlap = (tiles: { x: number; y: number; w: number; h: number }[]) => tiles.every((a, i) => tiles.every((b, j) => i === j || !tilesOverlap(a, b)));

describe('Flex Live participant layout (up to eight)', () => {
  it('supports eight participants and no more', () => { expect(FLEX_MAX_PARTICIPANTS).toBe(8); expect(gridTiles(12, true)).toHaveLength(8); });
  it.each([2, 4, 6, 8])('grid view with %i participants never overlaps or leaves the stage, upright and sideways', (n) => {
    for (const landscape of [true, false]) {
      const tiles = gridTiles(n, landscape);
      expect(tiles).toHaveLength(n);
      expect(tiles.every(tileInside)).toBe(true);
      expect(noOverlap(tiles)).toBe(true);
    }
  });
  it('the grid adjusts as people join or leave', () => {
    expect(gridShape(1, false)).toEqual({ cols: 1, rows: 1 });
    expect(gridShape(2, false)).toEqual({ cols: 1, rows: 2 });
    expect(gridShape(2, true)).toEqual({ cols: 2, rows: 1 });
    expect(gridShape(5, true)).toEqual({ cols: 3, rows: 2 });
    expect(gridShape(8, false)).toEqual({ cols: 2, rows: 4 });
    expect(gridShape(8, true)).toEqual({ cols: 4, rows: 2 });
  });
  it('a short last row is centred', () => {
    const tiles = gridTiles(3, true);
    const last = tiles[2]!;
    expect(last.x + last.w / 2).toBeCloseTo(0.5, 5);
  });
  it.each([1, 2, 3, 5, 8])('spotlight view with %i keeps one large picture and a strip without overlap', (n) => {
    for (const landscape of [true, false]) {
      const tiles = spotlightTiles(n, landscape);
      expect(tiles).toHaveLength(n);
      expect(tiles.every(tileInside)).toBe(true);
      expect(noOverlap(tiles)).toBe(true);
      if (n > 1) expect(tiles[0]!.w * tiles[0]!.h).toBeGreaterThan(tiles[1]!.w * tiles[1]!.h * 2);
    }
  });
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('%i guest windows never sit on top of each other', (n) => {
    const tiles = Array.from({ length: n }, (_, i) => railTile(i, n));
    expect(tiles.every(tileInside)).toBe(true);
    expect(noOverlap(tiles)).toBe(true);
  });
});

describe('Flex Live summary', () => {
  it('counts received safe-mode Shout Outs without inventing earnings', () => {
    expect(combineShoutOutFigures({ tipCount: 2, messageCount: 3, paidMessageCount: 0, tipEarningsCents: 575 })).toEqual({ count: 5, earningsCents: 575 });
  });
  it('does not report unknown message host shares as zero earnings', () => {
    expect(combineShoutOutFigures({ tipCount: 0, messageCount: 1, paidMessageCount: 1, tipEarningsCents: 0 })).toEqual({ count: 1, earningsCents: null });
  });
  it('keeps failed reads and incomplete earnings unknown', () => {
    expect(combineShoutOutFigures({ tipCount: null, messageCount: 1, paidMessageCount: null, tipEarningsCents: null })).toEqual({ count: null, earningsCents: null });
    expect(combineShoutOutFigures({ tipCount: 1001, messageCount: 0, paidMessageCount: 0, tipEarningsCents: null })).toEqual({ count: 1001, earningsCents: null });
  });
  it('counts only paid Shout Outs and uses the host share already stamped on each', () => {
    expect(summarizeShoutOuts([{ status: 'paid', streamer_payout: 4.5 }, { status: 'pending', streamer_payout: 9 }, { status: 'succeeded', streamer_payout: '1.25' }])).toEqual({ count: 2, earningsCents: 575 });
  });
  it('leaves promotion out when none was paid', () => {
    expect(summarizePromotions([{ status: 'pending', amount: 5, duration_seconds: 600 }])).toBeNull();
    expect(summarizePromotions([{ status: 'paid', amount: 5, duration_seconds: 600 }, { status: 'paid', amount: 10, duration_seconds: 1200 }])).toEqual({ count: 2, paidCents: 1500, seconds: 1800 });
  });
  it('counts each guest once and never the host', () => {
    expect(countGuests([{ user_id: 'h' }, { user_id: 'a' }, { user_id: 'a' }, { user_id: 'b' }, { user_id: null }], 'h')).toBe(2);
  });
  it('shows a figure that was never recorded as Not recorded, not zero', () => {
    expect(statText(null)).toBe(NOT_RECORDED);
    expect(statText(0)).toBe('0');
  });
  it('the shared recap has no money, no sales and no unrecorded figures', () => {
    const s: FlexSummary = { streamId: 'x', title: 'Friday flex', status: 'ended', startedAt: null, endedAt: null, durationSeconds: 125, viewers: 12, peakViewers: null, newFollowers: 3, guests: 2, shoutOutCount: 4, shoutOutEarningsCents: 900, reactions: 40, chatMessages: 0, promotion: null };
    const text = flexRecapText(s);
    expect(text).toBe('Flex Live recap: Friday flex · Live for 2m 5s · 12 viewers · 2 guests on camera · 40 reactions');
    expect(text).not.toMatch(/\$|sale|order|Not recorded/i);
  });
});

describe('Sharing an earlier picture to Community', () => {
  it('keeps the original date when it is known and never invents one', () => {
    expect(mediaUpdateCaption('profile_picture', '2026-12-12T19:56:13Z')).toBe('Updated my profile picture · Originally Dec 12, 2026');
    expect(mediaUpdateCaption('store_logo', null)).toBe('Updated my store logo');
    expect(mediaUpdateCaption('store_banner', 'not a date')).toBe('Updated my store banner');
  });
  it('private cover storage is never shareable', () => {
    expect(isShareableBucket('avatars')).toBe(true);
    expect(isShareableBucket('listing-images')).toBe(true);
    expect(isShareableBucket('personal-profile-media')).toBe(false);
  });
  it('builds the picture address from its stored path', () => {
    expect(historyPublicUrl('https://x.test/', 'avatars', 'abc/my pic.png')).toBe('https://x.test/storage/v1/object/public/avatars/abc/my%20pic.png');
  });
});
