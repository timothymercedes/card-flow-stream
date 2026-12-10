// Private calls inside Chat: the pure rules the screens share. Every limit is decided by the
// database (private_call_* functions); these helpers only describe what the database reported.
export type CallKind = 'voice' | 'video';
export type CallEndReason = 'completed' | 'time_limit' | 'unanswered' | 'declined' | 'cancelled';
export type CallHistoryRow = {
  call_id: string; kind: CallKind; status: string; end_reason: CallEndReason | null; created_by: string;
  created_at: string; connected_at: string | null; ended_at: string | null; my_status: string; i_joined: boolean; seconds: number | null;
};
export type CallOutcome = 'outgoing' | 'incoming' | 'missed' | 'declined' | 'cancelled' | 'unanswered' | 'completed' | 'ongoing';

/** An invitation is displayable only while the server-stamped ring window is open. */
export function currentCallInvitation(ring: { my_status: string; silenced: boolean; ring_expires_at: string | null }, nowMs: number): boolean {
  if (ring.my_status === 'joined') return true;
  return ring.my_status === 'ringing' && !ring.silenced && (secondsLeft(ring.ring_expires_at, nowMs) ?? 0) > 0;
}

/** A slow read from another account, or an older read, must never reopen a dismissed invitation. */
export function currentCallRead(owner: string | null, viewer: string | null, request: number, latest: number): boolean {
  return owner !== null && owner === viewer && request === latest;
}

/** Push delivery must expire with the invitation, or sooner if the call's own clock ends. */
export function privateCallPushExpiry(status: string, endsAt: string | null, ringExpiresAt: string | null, nowMs: number): string | null {
  if (status !== 'ringing' && status !== 'active') return null;
  const ringEnd = ringExpiresAt ? Date.parse(ringExpiresAt) : NaN;
  const callEnd = endsAt ? Date.parse(endsAt) : Infinity;
  const end = Math.min(ringEnd, callEnd);
  return Number.isFinite(end) && end > nowMs ? new Date(end).toISOString() : null;
}

/** Seconds left on a call, by the server's clock; never negative. */
export function secondsLeft(endsAt: string | null | undefined, serverNowMs: number): number | null {
  if (!endsAt) return null;
  const end = Date.parse(endsAt);
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - serverNowMs) / 1000)) : null;
}

/** 9:59 style clock for the countdown. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The warning to give when the countdown crosses two minutes or thirty seconds; each is given once. */
export function warningAt(previous: number | null, current: number | null): 120 | 30 | null {
  if (previous == null || current == null) return null;
  for (const mark of [30, 120] as const) if (previous > mark && current <= mark && current > 0) return mark;
  return null;
}

/** "3 h 12 min" until calling is available again, or null when there is no cooldown. */
export function cooldownParts(until: string | null | undefined, nowMs: number): { hours: number; minutes: number } | null {
  if (!until) return null;
  const left = Date.parse(until) - nowMs;
  if (!Number.isFinite(left) || left <= 0) return null;
  const minutes = Math.ceil(left / 60_000);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** How one call reads in a conversation's history, from the reader's side. */
export function callOutcome(row: Pick<CallHistoryRow, 'status' | 'end_reason' | 'created_by' | 'my_status' | 'i_joined' | 'connected_at'>, me: string): CallOutcome {
  const mine = row.created_by === me;
  if (row.status !== 'ended') return 'ongoing';
  if (row.connected_at && row.i_joined) return 'completed';
  if (mine) return row.end_reason === 'declined' ? 'declined' : row.end_reason === 'cancelled' ? 'cancelled' : row.connected_at ? 'outgoing' : 'unanswered';
  if (row.my_status === 'declined') return 'declined';
  return 'missed';
}

/** Tiles per row for the people on screen, so one to eight people always fit. */
export function gridColumns(people: number, wide: boolean): number {
  if (people <= 1) return 1;
  if (people === 2) return wide ? 2 : 1;
  if (people <= 4) return 2;
  return wide ? (people <= 6 ? 3 : 4) : 2;
}

/** The fixed messages the calling rules can answer with; anything else is shown as a general failure. */
export const CALL_MESSAGES = [
  'Calling is switched off right now', 'Video calls are paused right now', 'Group calls are paused right now',
  'Only verified members can make calls', 'Only verified members can join calls', 'Calling is restricted on your account',
  'You can call again after your cooldown ends', 'You can join calls again after your cooldown ends', 'You are already in a call',
  'Calling is busy right now. Please try again shortly', 'Please wait a while before calling again',
  'Nobody in this group can be called right now', 'This member is on another call', 'This member cannot be called right now',
  'This call has ended', 'This call is full', 'This member is already in the call', 'This member was already invited to this call',
  'Adding people is paused right now', 'A video request is already waiting for an answer', 'Your calling privacy does not allow video calls',
] as const;

export function callMessage(error: unknown): string | null {
  const text = error && typeof error === 'object' && 'message' in error ? String((error as { message: unknown }).message) : '';
  return CALL_MESSAGES.find(known => text.startsWith(known)) ?? null;
}

/** Keeps a floating window fully on screen. */
export function clampToScreen(x: number, y: number, width: number, height: number, screenWidth: number, screenHeight: number, margin = 8) {
  return { x: Math.min(Math.max(margin, x), Math.max(margin, screenWidth - width - margin)), y: Math.min(Math.max(margin, y), Math.max(margin, screenHeight - height - margin)) };
}
