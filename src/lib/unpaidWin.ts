// Live wins are payable only during the show. Official End Live has no grace period (Owner, Dec 25 2026).
// Missing/invalid end time is not proof of closure; processing payments are reconciled before inventory release.
export const UNPAID_WIN_WINDOW_HOURS = 0;
export const UNPAID_WIN_WINDOW_MINUTES = UNPAID_WIN_WINDOW_HOURS * 60;
const WINDOW_MS = UNPAID_WIN_WINDOW_MINUTES * 60_000;
export const UNPAID_WIN_EXPIRY_SETTING = "UNPAID_WIN_EXPIRY_RELEASED";

/** The moment an unpaid win expires; null while the show is still live (no end time yet). */
export function unpaidWinDeadline(showEndedAt: string | null | undefined): string | null {
  const t = showEndedAt ? Date.parse(showEndedAt) : NaN;
  return Number.isFinite(t) ? new Date(t + WINDOW_MS).toISOString() : null;
}
export type UnpaidWinState = "in_show" | "recovery" | "expired";
export function unpaidWinState(showEndedAt: string | null | undefined, nowMs: number): UnpaidWinState {
  const d = unpaidWinDeadline(showEndedAt);
  return !d ? "in_show" : Date.parse(d) > nowMs ? "recovery" : "expired";
}
/** Only a live win that is still unpaid and not already closed can expire. A paid or processing payment never does. */
export function winCanExpire(o: { stream_id?: string | null; payment_status?: string | null; status?: string | null; stripe_payment_intent_id?: string | null }): boolean {
  if (!o.stream_id) return false;
  if (o.status === "cancelled" || o.status === "canceled" || o.status === "refunded") return false;
  const pay = o.payment_status || "awaiting_payment";
  return pay === "awaiting_payment" || pay === "failed";
}
export const UNPAID_WIN_RULE = "Pay during the live show. Unpaid wins expire when the show officially ends. Payments already processing are reconciled before the item is released.";

/** A transport interruption never closes a show. Unknown status never grants a new payment attempt. */
export function liveWinPayable(show: { status?: string | null; ended_at?: string | null } | null | undefined): boolean {
  return !!show && !show.ended_at && (show.status === 'live' || show.status === 'paused');
}
