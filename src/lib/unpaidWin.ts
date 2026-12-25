// Unpaid live auction wins: the Owner's 3-hour rule (Dec 25 2026). Pure and client-safe.
// While the show is live the buyer fixes payment inside the show. Once the show ends, an unpaid win stays open for
// 3 hours and then expires: it is never a sale, never earns anything and never stays open indefinitely.
export const UNPAID_WIN_WINDOW_HOURS = 3;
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
export const UNPAID_WIN_RULE = `Pay during the show, or within ${UNPAID_WIN_WINDOW_HOURS} hours after it ends. After that the win expires and the item goes back to the seller.`;
