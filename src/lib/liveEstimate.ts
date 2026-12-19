import { classifyShipItem, methodSaysStiff, quoteShipping } from "./shippingRules";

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

/**
 * The shipping a buyer will really be charged for the item on screen, in cents. For a raw single card the server
 * ignores the show's saved figure and applies the card rule when it charges ($0.80 letter envelope under $20,
 * tracked from $20), so the live screen must show that same rule or the estimate would not match the charge.
 * Every other item uses the shipping the seller set for the show. A later win in the same show may add less,
 * because wins are combined into one package.
 */
export function liveShippingCents(input: { showCents: number; category?: string | null; title?: string | null; bidCents: number; /** False for a buyer outside the US: the server keeps the show's own shipping there. */ domestic?: boolean; /** The show's shipping method: a stiff envelope carries the USPS surcharge. */ method?: string | null }): number {
  const show = Math.max(0, Math.round(input.showCents));
  if (input.domestic === false) return show;
  if (classifyShipItem({ category: input.category, title: input.title ?? "" }) !== "single_card") return show;
  return quoteShipping([{ kind: "single_card", quantity: 1, valueCents: Math.max(0, Math.round(input.bidCents)), envelopeStiff: methodSaysStiff(input.method) }]).buyerCents;
}
