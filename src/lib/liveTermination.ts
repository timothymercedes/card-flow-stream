export function canEndLiveSession(ownerId: string, viewerId: string, roles: string[]): boolean {
  return ownerId === viewerId || roles.some(role => role === 'owner' || role === 'admin');
}
export function endedSessionPatch(endedAt: string) {
  // Never alter transaction, bid, winner, recording or activity fields.
  return { status: 'ended', is_active: false, ended_at: endedAt, pause_until: null };
}
export type RoundState = {
  mode: string | null; ends_at: string | null; current_bidder_id: string | null; current_bid: number | string | null;
  winner_id: string | null; winning_bid: number | string | null;
};
export type SettlementStep =
  | { kind: 'none' }                        // nothing owed to a bidder; the show may close
  | { kind: 'settle' }                      // timer expired: settle the round, then close
  | { kind: 'force_settle' }                // staff emergency: close the round early to the current high bidder, then close
  | { kind: 'wait'; secondsLeft: number }   // seller: the timer is still running
  | { kind: 'stuck' };                      // a bidder holds the round but there is no timer: staff review
const sameAmount = (a: number | string | null, b: number | string | null) => a !== null && b !== null && Number(a) === Number(b);
/** A buyer's winning bid is never dropped by ending a show: decide what must happen first. */
export function settlementBeforeEnd(stream: RoundState, opts: { staffEndingAnotherShow: boolean; nowMs: number }): SettlementStep {
  if (stream.mode === 'show_off') return { kind: 'none' };
  const expired = stream.ends_at !== null && new Date(stream.ends_at).getTime() <= opts.nowMs;
  const unsettled = stream.current_bidder_id !== null
    && !(stream.winner_id === stream.current_bidder_id && sameAmount(stream.winning_bid, stream.current_bid));
  if (!unsettled) return expired ? { kind: 'settle' } : { kind: 'none' };
  if (stream.ends_at === null) return { kind: 'stuck' };
  if (expired) return { kind: 'settle' };
  if (opts.staffEndingAnotherShow) return { kind: 'force_settle' };
  return { kind: 'wait', secondsLeft: Math.max(1, Math.ceil((new Date(stream.ends_at).getTime() - opts.nowMs) / 1000)) };
}
export async function disableBroadcast(account: string, token: string, inputId: string, sellerId: string, request: typeof fetch = fetch): Promise<void> {
  if (!/^[a-f0-9]{32}$/i.test(inputId) || !/^[a-f0-9]{32}$/i.test(account)) throw new Error('Broadcast identifier is invalid.');
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/stream/live_inputs/${inputId}`;
  // Database owners can edit connection fields. Only the provider's
  // server-written ownership stamp authorizes an external shutdown.
  const probe = await request(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  if (!probe.ok) throw new Error('The broadcast owner could not be verified.');
  const identity = await probe.json() as { success?: boolean; result?: { meta?: { pullbid_user_id?: string } } };
  if (!identity.success || !sellerId || identity.result?.meta?.pullbid_user_id !== sellerId) throw new Error('The broadcast owner could not be verified.');
  const response = await request(url, {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: false }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('The broadcast could not be stopped. Please retry.');
  const result = await response.json() as { success?: boolean; result?: { enabled?: boolean } };
  if (!result.success || result.result?.enabled !== false) throw new Error('Broadcast shutdown was not confirmed. Please retry.');
}