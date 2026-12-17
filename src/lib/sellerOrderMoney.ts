/**
 * What a seller keeps on one order, read from the order's own stored figures.
 * Every Seller Hub screen uses this, so an order card, the totals and Sales & Wallet cannot disagree.
 */
export type OrderMoneyInput = {
  amount?: number | string | null;
  shipping_amount?: number | string | null;
  platform_fee_cents?: number | null;
  commission_rate?: number | string | null;
  seller_processing_fee_cents?: number | null;
  seller_payout_amount?: number | string | null;
};

const cents = (n: number) => Math.round(n * 100);

export function sellerOrderMoney(o: OrderMoneyInput, defaultRate = 0.05) {
  const item = Math.max(0, Number(o.amount || 0) - Number(o.shipping_amount || 0));
  const commission = o.platform_fee_cents != null ? Number(o.platform_fee_cents) / 100 : item * Number(o.commission_rate ?? defaultRate);
  const processing = Number(o.seller_processing_fee_cents || 0) / 100;
  const computed = Math.max(0, item - commission - processing);
  const stored = o.seller_payout_amount != null ? Number(o.seller_payout_amount) : null;
  // The stored amount is what payouts use. A difference from the parts is shown, never corrected here.
  const gapCents = stored == null ? 0 : cents(item) - cents(commission) - cents(processing) - cents(stored);
  return { item, commission, processing, net: stored ?? computed, gapCents };
}
