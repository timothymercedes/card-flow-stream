/** How long checkout waits before it tells the buyer more, so no step is ever a bare spinner. */
export const DELIVERY_CHECK_LIMIT_MS = 12_000;
export const PAYMENT_SLOW_MS = 6_000;
export const PAYMENT_STALLED_MS = 20_000;

export type CheckoutWaitStage = "preparing" | "slow" | "stalled";
/** preparing: just a status line; slow: reassurance; stalled: reassurance plus Try again (the first request keeps running). */
export function checkoutWaitStage(waitedMs: number): CheckoutWaitStage {
  return waitedMs >= PAYMENT_STALLED_MS ? "stalled" : waitedMs >= PAYMENT_SLOW_MS ? "slow" : "preparing";
}
