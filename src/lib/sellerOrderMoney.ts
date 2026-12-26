/**
 * What a seller keeps on one order, read from the order's own stored figures.
 * Every Seller Hub screen uses this, so an order card, the totals and Sales & Wallet cannot disagree.
 */
export type OrderMoneyInput = {
  amount?: number | string | null;
  shipping_amount?: number | string | null;
  shipping_cents?: number | null;
  platform_fee_cents?: number | null;
  /** The commission actually charged on this order, recorded when it was paid. */
  commission_amount?: number | string | null;
  commission_rate?: number | string | null;
  seller_processing_fee_cents?: number | null;
  seller_payout_amount?: number | string | null;
  stream_id?: string | null;
};

const cents = (n: number) => Math.round(n * 100);
const PROCESSING_RATE = 0.029, PROCESSING_FIXED = 0.30;

export function sellerOrderMoney(o: OrderMoneyInput, defaultRate = 0.05) {
  const shipping = Number(o.shipping_amount ?? 0) || (o.shipping_cents ?? 0) / 100;
  const item = Math.max(0, Number(o.amount || 0) - shipping);
  // The commission recorded on the paid order is what was charged; the rate is only an estimate for an unpaid one.
  const commission = o.commission_amount != null ? Number(o.commission_amount)
    : o.platform_fee_cents != null ? Number(o.platform_fee_cents) / 100 : item * Number(o.commission_rate ?? defaultRate);
  // Older Live orders without a recorded figure: the seller's half of the estimated card processing.
  const processing = o.seller_processing_fee_cents != null ? Number(o.seller_processing_fee_cents) / 100
    : o.stream_id && item > 0 ? (item * PROCESSING_RATE + PROCESSING_FIXED) / 2 : 0;
  const computed = Math.max(0, item - commission - processing);
  const stored = o.seller_payout_amount != null ? Number(o.seller_payout_amount) : null;
  // The stored amount is what payouts use. A difference from the parts is shown, never corrected here.
  const gapCents = stored == null ? 0 : cents(item) - cents(commission) - cents(processing) - cents(stored);
  return { item, shipping, commission, processing, net: stored ?? computed, gapCents };
}

/** Payment states in which no money has been taken: nothing in them is a sale, a fee or earnings yet. */
const NOT_PAID = new Set(["", "awaiting_payment", "processing", "failed", "cancelled"]);

/**
 * True once the buyer's payment was taken and the order still stands. Seller Hub totals (gross sales, fees,
 * net earnings) count only these; an order still waiting for payment is shown apart and never as earnings.
 */
export function orderIsRealizedSale(o: { status?: string | null; payment_status?: string | null }): boolean {
  if (o.status === "cancelled" || o.payment_status === "refunded") return false;
  return !NOT_PAID.has(String(o.payment_status ?? ""));
}

/** True once the buyer's payment was ever taken, including sales refunded afterwards. Used for gross paid sales and for history. */
export function orderWasPaid(o: { payment_status?: string | null; paid_at?: string | null }): boolean {
  return !!o.paid_at || ["paid", "refunded", "partial_refund", "partially_refunded"].includes(String(o.payment_status ?? ""));
}

type SummaryOrder = OrderMoneyInput & { status?: string | null; payment_status?: string | null; paid_at?: string | null; refunded_amount?: number | string | null };
/**
 * The seller's figures, each with one meaning:
 *  - grossPaid: item value of every order whose payment was taken, refunded ones included (history is never rewritten);
 *  - refunds: item value given back on those orders;
 *  - netSales: grossPaid minus refunds;
 *  - fees and earnings: commission plus seller-paid processing, and what the seller keeps, on sales that still stand;
 *  - pending: earnings on standing sales not delivered yet.
 * Orders never paid (waiting, failed, expired, cancelled before payment) are in none of them.
 */
export function sellerSalesSummary(orders: readonly SummaryOrder[], defaultRate = 0.05) {
  let grossPaid = 0, refunds = 0, fees = 0, earnings = 0, pending = 0;
  for (const o of orders) {
    if (!orderWasPaid(o)) continue;
    const m = sellerOrderMoney(o, defaultRate);
    grossPaid += cents(m.item);
    if (o.payment_status === "refunded") { refunds += cents(m.item); continue; }
    if (o.payment_status === "partial_refund" || o.payment_status === "partially_refunded") refunds += Math.min(cents(m.item), cents(Number(o.refunded_amount || 0)));
    if (!orderIsRealizedSale(o)) continue;
    fees += cents(m.commission) + cents(m.processing);
    earnings += cents(m.net);
    if (o.status !== "delivered") pending += cents(m.net);
  }
  const d = (c: number) => c / 100;
  return { grossPaid: d(grossPaid), refunds: d(refunds), netSales: d(grossPaid - refunds), fees: d(fees), earnings: d(earnings), pending: d(pending) };
}
