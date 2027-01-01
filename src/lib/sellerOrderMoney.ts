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
  // The commission recorded on the paid order is what was charged. Without a recorded figure the amount is only an
  // estimate at the caller's rate: the order's own rate column is filled with 5% by default before any fee is decided,
  // so it is used only when it differs from that default.
  const commissionRecorded = o.commission_amount != null || o.platform_fee_cents != null;
  const ownRate = o.commission_rate != null && Number(o.commission_rate) !== 0.05 ? Number(o.commission_rate) : null;
  const commission = o.commission_amount != null ? Number(o.commission_amount)
    : o.platform_fee_cents != null ? Number(o.platform_fee_cents) / 100 : item * (ownRate ?? defaultRate);
  // Older Live orders without a recorded figure: the seller's half of the estimated card processing.
  const processing = o.seller_processing_fee_cents != null ? Number(o.seller_processing_fee_cents) / 100
    : o.stream_id && item > 0 ? (item * PROCESSING_RATE + PROCESSING_FIXED) / 2 : 0;
  const computed = Math.max(0, item - commission - processing);
  const stored = o.seller_payout_amount != null ? Number(o.seller_payout_amount) : null;
  // The stored amount is what payouts use. A difference from the parts is shown, never corrected here.
  const gapCents = stored == null ? 0 : cents(item) - cents(commission) - cents(processing) - cents(stored);
  return { item, shipping, commission, processing, net: stored ?? computed, gapCents, commissionRecorded };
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

/**
 * An order marked paid that was cancelled and has no payment reference, no charge and no refund: no money was ever taken
 * (records written before card payments existed). It is kept in history and is never a sale, a fee or earnings.
 * Applies only when the payment reference was loaded and is empty, so a screen that did not read it changes nothing.
 */
export function orderNeverCharged(o: { status?: string | null; payment_status?: string | null; stripe_payment_intent_id?: string | null; stripe_charge_id?: string | null; refunded_amount?: number | string | null }): boolean {
  if (o.status !== "cancelled" || o.payment_status !== "paid") return false;
  if (o.stripe_payment_intent_id !== null && o.stripe_payment_intent_id !== "") return false;
  if (o.stripe_charge_id) return false;
  return !(Number(o.refunded_amount ?? 0) > 0);
}

/** True once the buyer's payment was ever taken, including sales refunded afterwards. Used for gross paid sales and for history. */
export function orderWasPaid(o: { status?: string | null; payment_status?: string | null; paid_at?: string | null; stripe_payment_intent_id?: string | null; stripe_charge_id?: string | null; refunded_amount?: number | string | null }): boolean {
  if (orderNeverCharged(o)) return false;
  return !!o.paid_at || ["paid", "refunded", "partial_refund", "partially_refunded"].includes(String(o.payment_status ?? ""));
}

type SummaryOrder = OrderMoneyInput & { status?: string | null; payment_status?: string | null; paid_at?: string | null; refunded_amount?: number | string | null; stripe_payment_intent_id?: string | null; stripe_charge_id?: string | null; processing_fee_cents?: number | null };
/**
 * The seller's figures, each with one meaning:
 *  - grossPaid: item value of every order whose payment was taken, refunded ones included (history is never rewritten);
 *  - refunds: item value given back on those orders;
 *  - netSales: grossPaid minus refunds;
 *  - fees and earnings: commission plus seller-paid processing (also given apart as commission and processing), and what the seller keeps, on sales that still stand;
 *  - pending: earnings on standing sales not delivered yet;
 *  - shippingCollected: shipping the buyers paid on standing sales (never part of gross sales or commission);
 *  - processingNotCharged: recorded card processing on standing sales that the seller did not pay (the buyer or PullBid Live did).
 * Orders never paid (waiting, failed, expired, cancelled before payment) are in none of them.
 */
export function sellerSalesSummary(orders: readonly SummaryOrder[], defaultRate = 0.05) {
  let grossPaid = 0, refunds = 0, fees = 0, commission = 0, processing = 0, earnings = 0, pending = 0, shippingCollected = 0, processingNotCharged = 0;
  for (const o of orders) {
    if (!orderWasPaid(o)) continue;
    const m = sellerOrderMoney(o, defaultRate);
    grossPaid += cents(m.item);
    if (o.payment_status === "refunded") { refunds += cents(m.item); continue; }
    if (o.payment_status === "partial_refund" || o.payment_status === "partially_refunded") refunds += Math.min(cents(m.item), cents(Number(o.refunded_amount || 0)));
    if (!orderIsRealizedSale(o)) continue;
    fees += cents(m.commission) + cents(m.processing); commission += cents(m.commission); processing += cents(m.processing);
    earnings += cents(m.net);
    shippingCollected += cents(m.shipping);
    processingNotCharged += Math.max(0, Number(o.processing_fee_cents ?? 0) - cents(m.processing));
    if (o.status !== "delivered") pending += cents(m.net);
  }
  const d = (c: number) => c / 100;
  return { grossPaid: d(grossPaid), refunds: d(refunds), netSales: d(grossPaid - refunds), fees: d(fees), commission: d(commission), processing: d(processing), earnings: d(earnings), pending: d(pending), shippingCollected: d(shippingCollected), processingNotCharged: d(processingNotCharged) };
}

/** A deduction line in a money summary: "−$3.20", and "$0.00" (never "−$0.00") when nothing is deducted. */
export function deductionText(amount: number): string {
  const cents = Math.round(Math.abs(Number(amount) || 0) * 100);
  return cents === 0 ? "$0.00" : `−$${(cents / 100).toFixed(2)}`;
}
