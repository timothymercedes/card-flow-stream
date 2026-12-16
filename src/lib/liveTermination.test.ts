import { expect, it, vi } from 'vitest';
import { canEndLiveSession, disableBroadcast, endedSessionPatch } from './liveTermination';
it('only verified seller or admin/owner may end a session', () => {
  expect(canEndLiveSession('seller', 'seller', [])).toBe(true);
  expect(canEndLiveSession('seller', 'admin', ['admin'])).toBe(true);
  expect(canEndLiveSession('seller', 'owner', ['owner'])).toBe(true);
  expect(canEndLiveSession('seller', 'visitor', ['moderator'])).toBe(false);
});
it('ending retains bids, transactions, recordings and activity', () => {
  expect(endedSessionPatch('2026-11-23T17:44:00.000Z')).toEqual({ status: 'ended', is_active: false, ended_at: '2026-11-23T17:44:00.000Z', pause_until: null });
});
it('disables input without deleting recordings and confirms shutdown', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => Response.json({ success: true, result: init?.method === 'PUT' ? { enabled: false } : { meta: { pullbid_user_id: 'seller' } } }));
  await disableBroadcast('a'.repeat(32), 'test-token', 'b'.repeat(32), 'seller', request);
  expect(request.mock.calls[1]?.[1]?.method).toBe('PUT');
  expect(request.mock.calls[1]?.[1]?.body).toBe('{"enabled":false}');
  request.mockImplementation(async (_url, init) => Response.json({ success: true, result: init?.method === 'PUT' ? { enabled: true } : { meta: { pullbid_user_id: 'seller' } } }));
  await expect(disableBroadcast('a'.repeat(32), 'test-token', 'b'.repeat(32), 'seller', request)).rejects.toThrow('not confirmed');
});
it('refuses a poisoned credential pointing at another seller before any shutdown', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true, result: { meta: { pullbid_user_id: 'other-seller' } } }));
  await expect(disableBroadcast('a'.repeat(32), 'test-token', 'b'.repeat(32), 'seller', request)).rejects.toThrow('owner could not be verified');
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]?.[1]?.method).not.toBe('PUT');
});
it('refuses legacy or unavailable ownership evidence without disabling an input', async () => {
  for (const response of [Response.json({ success: true, result: {} }), Response.json({ success: false }), new Response('', { status: 403 })]) {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(disableBroadcast('a'.repeat(32), 'test-token', 'b'.repeat(32), 'seller', request)).rejects.toThrow('owner could not be verified');
    expect(request).toHaveBeenCalledTimes(1);
  }
});
import { settlementBeforeEnd } from './liveTermination';
const NOW = Date.parse('2026-12-03T18:00:00.000Z');
const round = (over: Partial<Parameters<typeof settlementBeforeEnd>[0]> = {}) => ({
  mode: 'auction', ends_at: '2026-12-03T18:00:30.000Z', current_bidder_id: 'buyer', current_bid: 20, winner_id: null, winning_bid: null, ...over,
});
it('a seller cannot end a show while a bidder holds a running round', () => {
  expect(settlementBeforeEnd(round(), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'wait', secondsLeft: 30 });
});
it('an expired round with a winning bidder is settled before the show ends', () => {
  expect(settlementBeforeEnd(round({ ends_at: '2026-12-03T17:59:59.000Z' }), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'settle' });
});
it('a staff emergency end settles the running round to the high bidder first', () => {
  expect(settlementBeforeEnd(round(), { staffEndingAnotherShow: true, nowMs: NOW })).toEqual({ kind: 'force_settle' });
});
it('a held round without a timer is never closed automatically', () => {
  expect(settlementBeforeEnd(round({ ends_at: null }), { staffEndingAnotherShow: true, nowMs: NOW })).toEqual({ kind: 'stuck' });
});
it('settled rounds, shows without a bidder and Flex close without settlement', () => {
  expect(settlementBeforeEnd(round({ winner_id: 'buyer', winning_bid: '20.00', ends_at: null }), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'none' });
  expect(settlementBeforeEnd(round({ current_bidder_id: null }), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'none' });
  expect(settlementBeforeEnd(round({ mode: 'show_off' }), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'none' });
});
it('a win recorded at a different amount than the held bid still counts as unsettled', () => {
  expect(settlementBeforeEnd(round({ winner_id: 'buyer', winning_bid: 15 }), { staffEndingAnotherShow: false, nowMs: NOW })).toEqual({ kind: 'wait', secondsLeft: 30 });
});
