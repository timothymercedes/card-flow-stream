import { describe, expect, it } from 'vitest';
import { CALL_MAX_INVITES, callIdFromMessage, callInvitees, callMessage, callView } from './chatCall';

const id = '11111111-2222-3333-4444-555555555555';
describe('chat video calls', () => {
  it('recognises only an exact call message', () => {
    expect(callIdFromMessage(callMessage(id))).toBe(id);
    expect(callIdFromMessage(`look at /live/${id}`)).toBeNull();
    expect(callIdFromMessage(`${callMessage(id)} extra`)).toBeNull();
    expect(callIdFromMessage('📹 Flex Live video call\n/live/not-an-id')).toBeNull();
    expect(callIdFromMessage(null)).toBeNull();
  });
  it('invites everyone else once, never the caller, up to the camera limit', () => {
    const people = ['me', 'a', 'a', 'b', 'c', 'd', 'e', 'f', 'g'].map(x => ({ id: x }));
    const out = callInvitees(people, 'me').map(p => p.id);
    expect(out).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(out).toHaveLength(CALL_MAX_INVITES);
  });
  it('shows each member only what their own invitation allows', () => {
    const live = { seller_id: 'host', status: 'live', ended_at: null };
    expect(callView('host', live, null)).toBe('host');
    expect(callView('x', null, { status: 'pending' })).toBe('invited');
    expect(callView('x', live, { status: 'accepted' })).toBe('accepted');
    expect(callView('x', null, { status: 'accepted' })).toBe('offline');
    expect(callView('x', null, { status: 'pending' })).toBe('invited');
    expect(callView('x', null, { status: 'declined' })).toBe('declined');
    expect(callView('x', live, null)).toBe('watch');
    // A private room the member was never invited to stays closed.
    expect(callView('x', null, null)).toBe('unavailable');
  });
  it('an ended call can no longer be joined by anyone', () => {
    const ended = { seller_id: 'host', status: 'ended', ended_at: '2026-12-09T12:00:00Z' };
    expect(callView('host', ended, null)).toBe('ended');
    expect(callView('x', ended, { status: 'pending' })).toBe('ended');
    expect(callView('x', ended, { status: 'accepted' })).toBe('ended');
  });
});
