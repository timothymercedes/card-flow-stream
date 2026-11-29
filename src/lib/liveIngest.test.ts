import { describe, expect, it } from 'vitest';
import { canAutoPublishBrowser, canRunAuction, connectingStreamFields, ingestConnectedFields, isFlexMode, isPublicLive, shouldFinalizeAuction } from './liveIngest';

describe('ingest-gated room visibility and Flex separation', () => {
  it('starts immediate browser rooms inactive and scheduled, never publicly live', () => {
    expect(connectingStreamFields()).toEqual({ status: 'scheduled', is_active: false, started_at: null });
    expect(isPublicLive('scheduled', false, false, false)).toBe(false);
  });
  it('marks a room live only after confirmed ingest', () => {
    expect(ingestConnectedFields('2026-11-29T08:00:00Z')).toEqual({ status: 'live', is_active: true, started_at: '2026-11-29T08:00:00Z' });
    expect(isPublicLive('live', true, false, false)).toBe(true);
    expect(isPublicLive('live', true, true, false)).toBe(false);
    expect(isPublicLive('live', true, false, true)).toBe(false);
  });
  it('auto-publishes only for the owner with private WHIP in a supported state', () => {
    expect(canAutoPublishBrowser('scheduled', true, true)).toBe(true);
    expect(canAutoPublishBrowser('live', true, true)).toBe(true);
    expect(canAutoPublishBrowser('paused', true, true)).toBe(false);
    expect(canAutoPublishBrowser('ended', true, true)).toBe(false);
    expect(canAutoPublishBrowser('scheduled', false, true)).toBe(false);
    expect(canAutoPublishBrowser('scheduled', true, false)).toBe(false);
  });
  it('keeps Flex social-only even when an auction timer or legacy listing type is populated', () => {
    for (const listingType of ['auction', 'buy_now', 'offer']) {
      expect(canRunAuction({ mode: 'show_off', listing_type: listingType } as any, true)).toBe(false);
    }
    expect(canRunAuction({ mode: 'auction' }, true)).toBe(true);
    expect(canRunAuction({ mode: 'auction' }, false)).toBe(false);
    expect(isFlexMode('show_off')).toBe(true);
    expect(shouldFinalizeAuction('show_off', '2026-11-29T09:00:00Z')).toBe(false);
    expect(shouldFinalizeAuction('auction', '2026-11-29T09:00:00Z')).toBe(true);
    expect(shouldFinalizeAuction('auction', null)).toBe(false);
  });
});
