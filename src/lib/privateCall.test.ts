import { describe, expect, it } from 'vitest';
import { callMessage, callOutcome, clampToScreen, clock, cooldownParts, currentCallInvitation, currentCallRead, gridColumns, privateCallPushExpiry, secondsLeft, warningAt } from './privateCall';

const ME = 'me', OTHER = 'other';
const row = (over: Partial<Parameters<typeof callOutcome>[0]>) => ({ status: 'ended', end_reason: 'completed' as const, created_by: ME, my_status: 'left', i_joined: true, connected_at: '2026-12-10T00:00:00Z', ...over });

describe('private call invitation freshness', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const ring = { my_status: 'ringing', silenced: false, ring_expires_at: '2026-12-10T00:00:45Z' };
  it('stops displaying the incoming call after its 45-second window', () => {
    expect(currentCallInvitation(ring, now + 44_000)).toBe(true);
    expect(currentCallInvitation(ring, now + 45_000)).toBe(false);
  });
  it('does not ring silenced or already declined invitations', () => {
    expect(currentCallInvitation({ ...ring, silenced: true }, now)).toBe(false);
    expect(currentCallInvitation({ ...ring, my_status: 'declined' }, now)).toBe(false);
    expect(currentCallInvitation({ ...ring, ring_expires_at: null }, now)).toBe(false);
  });
  it('keeps a joined call available for rejoining without restarting its ring', () => {
    expect(currentCallInvitation({ ...ring, my_status: 'joined' }, now + 46_000)).toBe(true);
  });
  it('ignores a late result from another account', () => {
    expect(currentCallRead(ME, OTHER, 1, 1)).toBe(false);
    expect(currentCallRead(ME, null, 1, 1)).toBe(false);
    expect(currentCallRead(ME, ME, 1, 1)).toBe(true);
  });
  it('ignores a late result superseded by an answer or cancellation read', () => {
    expect(currentCallRead(ME, ME, 1, 2)).toBe(false);
    expect(currentCallRead(ME, ME, 2, 2)).toBe(true);
  });
  it('never sends a push for an ended call or expired invitation', () => {
    expect(privateCallPushExpiry('ended', null, ring.ring_expires_at, now)).toBeNull();
    expect(privateCallPushExpiry('ringing', null, ring.ring_expires_at, now + 45_000)).toBeNull();
    expect(privateCallPushExpiry('ringing', null, 'invalid', now)).toBeNull();
  });
  it('expires delivery at the earlier of the invitation and call deadline', () => {
    expect(privateCallPushExpiry('ringing', null, ring.ring_expires_at, now)).toBe('2026-12-10T00:00:45.000Z');
    expect(privateCallPushExpiry('active', '2026-12-10T00:00:30Z', ring.ring_expires_at, now)).toBe('2026-12-10T00:00:30.000Z');
  });
});

describe('private call countdown', () => {
  it('counts down from the server clock and never below zero', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(secondsLeft('2026-12-10T00:10:00Z', now)).toBe(600);
    expect(secondsLeft('2026-12-10T00:10:00Z', now + 601_000)).toBe(0);
    expect(secondsLeft(null, now)).toBeNull();
    expect(clock(600)).toBe('10:00');
    expect(clock(29)).toBe('0:29');
  });
  it('warns once at two minutes and once at thirty seconds', () => {
    expect(warningAt(121, 120)).toBe(120);
    expect(warningAt(120, 119)).toBeNull();
    expect(warningAt(31, 30)).toBe(30);
    expect(warningAt(30, 29)).toBeNull();
    expect(warningAt(1, 0)).toBeNull();
    expect(warningAt(null, 100)).toBeNull();
    expect(warningAt(200, 20)).toBe(30);
  });
  it('shows the four-hour cooldown as hours and minutes, and nothing once it is over', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(cooldownParts('2026-12-10T04:00:00Z', now)).toEqual({ hours: 4, minutes: 0 });
    expect(cooldownParts('2026-12-10T03:12:00Z', now)).toEqual({ hours: 3, minutes: 12 });
    expect(cooldownParts('2026-12-09T23:59:00Z', now)).toBeNull();
    expect(cooldownParts(null, now)).toBeNull();
  });
});

describe('private call history', () => {
  it('names each kind of call from the reader’s side', () => {
    expect(callOutcome(row({}), ME)).toBe('completed');
    expect(callOutcome(row({ status: 'active' }), ME)).toBe('ongoing');
    expect(callOutcome(row({ connected_at: null, i_joined: true, end_reason: 'unanswered' }), ME)).toBe('unanswered');
    expect(callOutcome(row({ connected_at: null, end_reason: 'declined' }), ME)).toBe('declined');
    expect(callOutcome(row({ connected_at: null, end_reason: 'cancelled' }), ME)).toBe('cancelled');
    expect(callOutcome(row({ created_by: OTHER, connected_at: null, i_joined: false, my_status: 'missed', end_reason: 'unanswered' }), ME)).toBe('missed');
    expect(callOutcome(row({ created_by: OTHER, connected_at: null, i_joined: false, my_status: 'missed', end_reason: 'cancelled' }), ME)).toBe('missed');
    expect(callOutcome(row({ created_by: OTHER, connected_at: null, i_joined: false, my_status: 'declined', end_reason: 'declined' }), ME)).toBe('declined');
    // A group call that went on without the reader is still a missed call for them.
    expect(callOutcome(row({ created_by: OTHER, i_joined: false, my_status: 'missed' }), ME)).toBe('missed');
  });
});

describe('private call screens', () => {
  it('fits one to eight people', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(n => gridColumns(n, true))).toEqual([1, 2, 2, 2, 3, 3, 4, 4]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(n => gridColumns(n, false))).toEqual([1, 1, 2, 2, 2, 2, 2, 2]);
  });
  it('keeps the floating window on screen', () => {
    expect(clampToScreen(-50, -50, 160, 220, 390, 844)).toEqual({ x: 8, y: 8 });
    expect(clampToScreen(999, 999, 160, 220, 390, 844)).toEqual({ x: 222, y: 616 });
  });
  it('passes on only the fixed calling messages', () => {
    expect(callMessage({ message: 'This member is on another call' })).toBe('This member is on another call');
    expect(callMessage({ message: 'relation "private_calls" does not exist' })).toBeNull();
    expect(callMessage(null)).toBeNull();
  });
});
