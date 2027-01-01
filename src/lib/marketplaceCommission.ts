import { STANDARD_RATE_BPS } from "./sellerTiers";

/**
 * Trusted marketplace commission. Order rows are buyer-creatable, so the
 * stored commission_rate is never used to price a checkout or payout.
 * The fee charged comes from the seller's recorded rate (feePolicy.server.ts); this is only the figure used when no
 * recorded rate is at hand, and it is the Standard rate of the tier schedule, never the retired 5%.
 */
export const TRUSTED_MARKETPLACE_COMMISSION_RATE = STANDARD_RATE_BPS / 10_000;

/** Ignores any client-supplied rate and returns the trusted server rate. */
export function trustedCommissionRate(_clientSupplied?: unknown): number {
  return TRUSTED_MARKETPLACE_COMMISSION_RATE;
}

/** Commission and seller payout (before processing fees) for an item subtotal. */
export function computeCommission(itemSubtotalCents: number) {
  const subtotal = Math.max(0, Math.round(itemSubtotalCents));
  const commissionCents = Math.round(subtotal * TRUSTED_MARKETPLACE_COMMISSION_RATE);
  return { commissionRate: TRUSTED_MARKETPLACE_COMMISSION_RATE, commissionCents, sellerGrossCents: subtotal - commissionCents };
}
