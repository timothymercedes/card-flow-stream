/**
 * Postage a seller owes PullBid Live (Owner rule, Dec 19 2026): free shipping the seller offered, the seller's own
 * shipping promotion, and postage that cost more because of the seller's packaging information. It is collected only
 * from that seller's earnings, never from a card or bank account, and never for orders paid before collection began.
 * Pure and client-safe.
 */
import { NONMACHINABLE_SURCHARGE_CENTS } from "./shippingRules";

export type PostageReason = "free_shipping" | "shipping_promotion" | "packaging_information";
export type PostageOwed = { sellerCents: number; reviewCents: number; reason: PostageReason | null; explanation: string };

/**
 * Splits postage the buyer did not pay between the seller and a review. The seller owes all of it when the seller
 * offered free shipping; otherwise only what the seller's own discount took off and, for a letter that turned out
 * stiff without the listing saying so, the USPS surcharge. Anything else is never charged without a review.
 */
export function sellerPostageOwed(i: { postageCents: number; buyerShippingCents: number; sellerFundedCents?: number; sellerFree?: boolean; nonmachinable?: boolean; declaredStiff?: boolean }): PostageOwed | null {
  const postage = Math.round(i.postageCents), buyer = Math.max(0, Math.round(i.buyerShippingCents));
  if (!Number.isSafeInteger(postage) || !Number.isSafeInteger(buyer)) return null;
  const gap = postage - buyer;
  if (!(gap > 0)) return null;
  const funded = Math.max(0, Math.round(i.sellerFundedCents ?? 0)) || 0;
  if (i.sellerFree && buyer === 0) return { sellerCents: gap, reviewCents: 0, reason: "free_shipping", explanation: "You offered free shipping on this order, so its postage is yours to pay." };
  const stiff = i.nonmachinable === true && i.declaredStiff !== true ? NONMACHINABLE_SURCHARGE_CENTS : 0;
  const sellerCents = Math.min(gap, funded + stiff);
  const reviewCents = gap - sellerCents;
  if (sellerCents <= 0) return { sellerCents: 0, reviewCents, reason: null, explanation: "Postage cost more than the buyer's shipping payment." };
  if (stiff > 0 && funded === 0) return { sellerCents, reviewCents, reason: "packaging_information", explanation: "The envelope was stiff but the listing did not say so, so the buyer was charged ordinary letter postage." };
  return { sellerCents, reviewCents, reason: "shipping_promotion", explanation: stiff > 0 ? "Your own shipping discount lowered what the buyer paid, and the envelope was stiff without the listing saying so." : "Your own shipping discount lowered what the buyer paid, so the difference is yours to pay." };
}

export const POSTAGE_REASON_LABEL: Record<PostageReason, string> = {
  free_shipping: "Free shipping you offered", shipping_promotion: "Your shipping discount", packaging_information: "Packaging information",
};

export type PostageCharge = {
  id: string; orderId: string; createdAt: string; reason: PostageReason; explanation: string; test: boolean;
  postageCents: number; buyerPaidCents: number; sellerDiscountCents: number; originalCents: number; amountCents: number;
  keptCents: number; returnDueCents: number; state: "open" | "disputed" | "cancelled"; disputeUntil: string; decisionNote: string | null;
  keptFrom: { orderId: string; cents: number }[];
};
export type PostageView = { installed: boolean; charges: PostageCharge[] };
export type PostageStatus = "cancelled" | "disputed" | "collected" | "held" | "part_kept" | "waiting";
/** Where one charge stands. Inside the dispute time a kept amount is only held; a disputed amount is never final. */
export function postageStatus(c: Pick<PostageCharge, "state" | "amountCents" | "keptCents" | "disputeUntil">, nowMs: number): PostageStatus {
  if (c.state === "cancelled" || c.amountCents === 0) return "cancelled";
  if (c.state === "disputed") return "disputed";
  const final = !(nowMs < Date.parse(c.disputeUntil));
  if (c.keptCents >= c.amountCents) return final ? "collected" : "held";
  return c.keptCents > 0 ? "part_kept" : "waiting";
}
export const POSTAGE_STATUS_LABEL: Record<PostageStatus, string> = {
  cancelled: "Cancelled — nothing is owed", disputed: "Disputed — nothing more is kept during review", collected: "Collected from your earnings",
  held: "Kept back from your earnings until the dispute time ends", part_kept: "Partly kept — the rest comes from your next earnings", waiting: "Will come from this order's earnings",
};
export const postageCanDispute = (c: Pick<PostageCharge, "state" | "amountCents" | "disputeUntil">, nowMs: number): boolean => c.state === "open" && c.amountCents > 0 && nowMs < Date.parse(c.disputeUntil);
/** Still owed and not yet kept: only open charges count; a disputed or cancelled one never does. */
export function postageOutstandingCents(charges: readonly Pick<PostageCharge, "state" | "amountCents" | "keptCents" | "test">[]): number {
  return charges.reduce((a, c) => a + (c.state === "open" && !c.test ? Math.max(0, c.amountCents - c.keptCents) : 0), 0);
}
export function postageKeptCents(charges: readonly Pick<PostageCharge, "keptCents" | "test">[]): number {
  return charges.reduce((a, c) => a + (c.test ? 0 : Math.max(0, c.keptCents)), 0);
}

export type PostageOverview =
  | { installed: false }
  | { installed: true; isOwner: boolean; enabled: boolean; disputeHours: number; effectiveFrom: string; environment: "production" | "test";
      totals: { chargedCents: number; owedCents: number; keptCents: number; outstandingCents: number; disputedCents: number; returnDueCents: number; charges: number };
      complete: boolean; review: (PostageCharge & { sellerId: string; sellerName: string | null; disputeNote: string | null })[] };
/** Charged − cancelled or lowered = owed; owed − kept = outstanding. Test postage is never counted. */
export function postageTotals(rows: readonly (Pick<PostageCharge, "originalCents" | "amountCents" | "keptCents" | "returnDueCents" | "state" | "test">)[]) {
  const real = rows.filter((r) => !r.test);
  const sum = (pick: (r: (typeof real)[number]) => number) => real.reduce((a, r) => a + pick(r), 0);
  return {
    charges: real.length, chargedCents: sum((r) => r.originalCents), owedCents: sum((r) => r.amountCents), keptCents: sum((r) => r.keptCents),
    outstandingCents: sum((r) => (r.state === "open" ? Math.max(0, r.amountCents - r.keptCents) : 0)), disputedCents: sum((r) => (r.state === "disputed" ? r.amountCents : 0)), returnDueCents: sum((r) => r.returnDueCents),
  };
}
