/** PB Store (internal channel pb_store) is company-owned retail: PullBid Live is the merchant and keeps the whole sale.
 *  Staff post products on the company's behalf; they never own the goods, earn from them or need a payout account. */
export const COMPANY_RETAIL_MIXED_MESSAGE = "PB Store items are paid for separately from other items. Please pay for them on their own.";

/** "all" = every order is PB Store retail, "none" = no order is, "mixed" = must be split before paying. */
export function companyRetailCheckout(orders: Array<{ company_retail?: boolean | null }>): "all" | "none" | "mixed" {
  const retail = orders.filter((o) => o.company_retail === true).length;
  return retail === 0 ? "none" : retail === orders.length ? "all" : "mixed";
}

/** Cart groups: a staff member's own Marketplace items and the PB Store items they posted are never paid together. */
export function cartGroupKey(order: { seller_id: string; company_retail?: boolean | null }): string {
  return order.company_retail === true ? `${order.seller_id}:pb-hub` : order.seller_id;
}
export const cartGroupSeller = (key: string): string => key.split(":")[0]!;
export const cartGroupIsRetail = (key: string): boolean => key.endsWith(":pb-hub");

/** What a PB Store retail order records for the seller side: nothing. */
export const COMPANY_RETAIL_ORDER_ACCOUNTING = { commission_rate: 0, commission_amount: 0, seller_payout_amount: 0, seller_stripe_account_id: null, seller_processing_fee_cents: 0 } as const;
