/**
 * Seller stamp credit (owner decision Dec 1, 2026 — prepared, not yet applied to payments).
 * When a card ships as an untracked top-loader envelope, the seller pays for the stamp themselves
 * (the app cannot print letter stamps), so the buyer's shipping payment belongs to the seller.
 * If an app label is bought for the order, the buyer's shipping payment covers that label instead.
 */
export function sellerStampCreditCents(input: {
  buyerShippingPaidCents: number;
  untrackedEnvelope: boolean;
  appLabelPurchased: boolean;
}): number {
  const paid = Number.isFinite(input.buyerShippingPaidCents) ? Math.max(0, Math.round(input.buyerShippingPaidCents)) : 0;
  if (!input.untrackedEnvelope || input.appLabelPurchased) return 0;
  return paid;
}
