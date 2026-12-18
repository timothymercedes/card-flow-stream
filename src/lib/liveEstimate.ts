/**
 * The buyer's estimated total on the live screen, in cents: winning bid + shipping + card processing + sales tax.
 * The server preview's `buyerTotal` is the item plus card processing only; shipping and tax are charged on top of
 * it (as the real charge does), so both are added here. Leaving shipping out showed $1.05 for a $1.00 bid with
 * $0.78 shipping and $0.05 processing instead of $1.83.
 */
export function liveEstimatedTotalCents(input: {
  bidCents: number;
  shippingCents: number;
  fallbackProcessingCents: number;
  preview?: { buyerTotal: number; shippingCents: number; taxCents: number } | null;
}): number {
  const p = input.preview;
  if (p) return Math.round(p.buyerTotal) + Math.round(p.shippingCents) + Math.round(p.taxCents);
  return Math.round(input.bidCents) + Math.round(input.shippingCents) + Math.round(input.fallbackProcessingCents);
}
