/** Approved accounting rule only; not connected to label purchases or balances yet. */
export function sellerLabelShortfallCents(labelCostCents: number, buyerShippingPaidCents: number): number {
  for (const amount of [labelCostCents, buyerShippingPaidCents]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Shipping amounts must be non-negative integer cents");
    }
  }
  return Math.max(0, labelCostCents - buyerShippingPaidCents);
}