/**
 * The dedicated shipping ledger (Owner rule, Dec 19 2026): every cent of shipping money on its own, apart from
 * merchandise, commission, earnings, processing fees and sales tax. Lines are permanent; a correction is a new line.
 * Money that is still unassigned on an order is neither profit nor seller earnings.
 */
/** Orders paid before the ledger was installed are never written to it (their shipping stays in the earlier records). */
export const SHIPPING_LEDGER_SINCE = '2026-12-19T04:00:00Z';
export type LedgerEnvironment = 'production' | 'test';
export type LedgerKind = 'buyer_paid' | 'postage_purchased' | 'postage_refunded' | 'carrier_adjustment' | 'seller_funded' | 'promotion' | 'combined_adjustment' | 'buyer_refund' | 'allocation';
export type LedgerFunder = 'buyer' | 'seller' | 'platform';
export type LedgerLine = { order_id: string; seller_id: string; environment: LedgerEnvironment; kind: LedgerKind; amount_cents: number; funder: LedgerFunder; reference: string; note?: string | null };
export type LedgerOrder = { id: string; seller_id: string | null; shipping_amount?: number | string | null; paid_at?: string | null; payment_status?: string | null; delivery_choice?: string | null };

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
/** True when this order's shipping money is kept in the ledger. */
export function ledgerTracks(o: LedgerOrder): boolean {
  if (!o.seller_id || !o.paid_at) return false;
  const paid = Date.parse(o.paid_at);
  return Number.isFinite(paid) && paid >= Date.parse(SHIPPING_LEDGER_SINCE);
}
/** The line for shipping a buyer paid at checkout. Null when nothing was charged for shipping (free shipping, Local Pickup). */
export function buyerPaidLine(o: LedgerOrder, environment: LedgerEnvironment, paymentRef: string): LedgerLine | null {
  const amount = cents(o.shipping_amount);
  if (!ledgerTracks(o) || o.payment_status !== 'paid' || !Number.isInteger(amount) || amount <= 0 || !paymentRef) return null;
  return { order_id: o.id, seller_id: o.seller_id!, environment, kind: 'buyer_paid', amount_cents: amount, funder: 'buyer', reference: `payment:${paymentRef}` };
}
/** The line for postage actually bought. When the buyer paid nothing for shipping, the seller chose free shipping and funds it. */
export function postageLine(o: LedgerOrder, environment: LedgerEnvironment, transactionId: string | null, costCents: number): LedgerLine | null {
  if (!ledgerTracks(o) || !transactionId || !Number.isInteger(costCents) || costCents <= 0) return null;
  return { order_id: o.id, seller_id: o.seller_id!, environment, kind: 'postage_purchased', amount_cents: costCents, funder: cents(o.shipping_amount) > 0 ? 'platform' : 'seller', reference: `label:${transactionId}` };
}
/** The line for a label the carrier confirmed as refunded. */
export function postageRefundLine(o: LedgerOrder, environment: LedgerEnvironment, transactionId: string | null, costCents: number): LedgerLine | null {
  const bought = postageLine(o, environment, transactionId, costCents);
  return bought ? { ...bought, kind: 'postage_refunded', reference: `label-refund:${transactionId}` } : null;
}
/** The line for shipping returned to the buyer in a full refund: one per order, whichever notice records it first. */
export function buyerRefundLine(o: LedgerOrder, environment: LedgerEnvironment, refundId: string): LedgerLine | null {
  const amount = cents(o.shipping_amount);
  if (!ledgerTracks(o) || !refundId || !Number.isInteger(amount) || amount <= 0) return null;
  return { order_id: o.id, seller_id: o.seller_id!, environment, kind: 'buyer_refund', amount_cents: amount, funder: 'buyer', reference: 'full-refund', note: `refund ${refundId}`.slice(0, 120) };
}
/** Shipping still unassigned on one order, the same sum the database step shipping_ledger_unassigned_cents makes. */
export function unassignedCents(lines: readonly { kind: string; amount_cents: number }[]): number {
  let n = 0;
  for (const l of lines) {
    if (l.kind === 'buyer_paid' || l.kind === 'postage_refunded') n += l.amount_cents;
    else if (l.kind === 'postage_purchased' || l.kind === 'carrier_adjustment' || l.kind === 'buyer_refund' || l.kind === 'allocation') n -= l.amount_cents;
  }
  return n;
}
