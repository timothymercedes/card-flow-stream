// What a seller would keep if an offer were accepted at a given price: an estimate from the seller's own recorded
// selling rate. Pure and client-safe. It is shown only to the seller, never to a buyer, and promises nothing:
// the actual figures are fixed when the buyer pays.
import { sellingFeeCents } from "./sellerTiers";

/** Card processing on a US card payment: 2.9% of what the buyer pays plus $0.30. */
export const CARD_PROCESSING_BPS = 290, CARD_PROCESSING_FIXED_CENTS = 30;

export type ProceedsEstimate = {
  priceCents: number; rateBps: number;
  /** Selling fee on the item price at the seller's recorded rate. Never charged on shipping or sales tax. */
  sellingFeeCents: number;
  /** Null when the buyer pays card processing. Otherwise the part worked out on the item price alone: the final
   *  amount also covers the buyer's shipping and sales tax, which are known only at checkout, so it can be higher. */
  processingOnItemCents: number | null;
  /** Item price minus the selling fee and, when the seller pays it, processing on the item price. Never below zero. */
  estimatedNetCents: number;
};

export function estimateOfferProceeds(input: { priceCents: number; rateBps: number; sellerPaysProcessing: boolean }): ProceedsEstimate | null {
  const price = Math.round(Number(input.priceCents)), rate = Math.round(Number(input.rateBps));
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(rate) || rate < 0 || rate > 10_000) return null;
  const fee = sellingFeeCents(price, rate);
  const processing = input.sellerPaysProcessing ? Math.round((price * CARD_PROCESSING_BPS) / 10_000) + CARD_PROCESSING_FIXED_CENTS : null;
  return { priceCents: price, rateBps: rate, sellingFeeCents: fee, processingOnItemCents: processing, estimatedNetCents: Math.max(0, price - fee - (processing ?? 0)) };
}

/** The rate a sale made now would be charged: the seller's recorded tier rate, or the new-seller promotion when it is open and lower. */
export function chargedRateBps(rate: { current: { rateBps: number }; promo?: { status: string; rateBps: number } | null; tiersActive: boolean }): number | null {
  if (!rate.tiersActive) return null;
  const open = !!rate.promo && ["awaiting_first_sale", "active", "extended"].includes(rate.promo.status);
  return open && rate.promo ? Math.min(rate.promo.rateBps, rate.current.rateBps) : rate.current.rateBps;
}

/** The Owner's wording, used unchanged wherever sellers learn about selling costs. */
export const LOWER_COSTS_MESSAGE = "Lower selling costs can give you more flexibility to negotiate with buyers, make competitive offers and grow your business.";
