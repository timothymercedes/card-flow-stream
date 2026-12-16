/** End-of-show figures for the host. Every number comes from saved records; anything not recorded stays null and is shown as a dash. */
export type ShowOrderRow = { amount: number | string | null; quantity: number | null; payment_status: string | null; status: string | null; commission_amount: number | string | null; commission_rate: number | string | null; seller_processing_fee_cents: number | null; seller_payout_amount: number | string | null; shipped_at: string | null; is_giveaway?: boolean | null };
export type ShowSummary = {
  streamId: string; title: string; flex: boolean;
  orders: number; items: number; grossCents: number; feesCents: number; netCents: number;
  pendingPayments: number; toShip: number;
  tipsCents: number; tipCount: number;
  viewers: number | null; peakViewers: number | null; newFollowers: number | null; durationSeconds: number | null;
};
const cents = (value: number | string | null | undefined) => Math.round(Number(value ?? 0) * 100) || 0;
const cancelled = (o: ShowOrderRow) => o.status === 'cancelled' || o.payment_status === 'refunded' || o.payment_status === 'failed' || o.payment_status === 'chargeback';

/** Sales that still stand (cancelled, refunded and failed orders are left out). Fees and net are estimates until payment and delivery finish. */
export function summarizeShowOrders(rows: readonly ShowOrderRow[]) {
  const kept = rows.filter((o) => !cancelled(o) && o.is_giveaway !== true);
  let grossCents = 0, feesCents = 0, netCents = 0, items = 0, pendingPayments = 0, toShip = 0;
  for (const o of kept) {
    const gross = cents(o.amount);
    const commission = o.commission_amount != null ? cents(o.commission_amount) : Math.round(gross * Number(o.commission_rate ?? 0));
    const fees = commission + Math.max(0, Number(o.seller_processing_fee_cents ?? 0));
    grossCents += gross; feesCents += fees;
    netCents += o.seller_payout_amount != null ? cents(o.seller_payout_amount) : gross - fees;
    items += Math.max(1, Number(o.quantity ?? 1));
    if (o.payment_status !== 'paid') pendingPayments += 1;
    else if (!o.shipped_at && o.status !== 'shipped' && o.status !== 'delivered') toShip += 1;
  }
  return { orders: kept.length, items, grossCents, feesCents, netCents, pendingPayments, toShip };
}
export function showDurationSeconds(startedAt: string | null, endedAt: string | null): number | null {
  if (!startedAt || !endedAt) return null;
  const seconds = Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}
export function formatDuration(seconds: number | null): string {
  if (seconds == null) return '—';
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
}
export const money = (centsValue: number) => `$${(centsValue / 100).toFixed(2)}`;
