/**
 * What a seller keeps on one order, read from the order's own stored figures.
 * Every Seller Hub screen uses this, so an order card, the totals and Sales & Wallet cannot disagree.
 */
export type OrderMoneyInput = {
  amount?: number | string | null;
  shipping_amount?: number | string | null;
  shipping_cents?: number | null;
  platform_fee_cents?: number | null;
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
  const commission = o.platform_fee_cents != null ? Number(o.platform_fee_cents) / 100 : item * Number(o.commission_rate ?? defaultRate);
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
