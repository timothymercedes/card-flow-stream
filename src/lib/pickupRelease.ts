/**
 * Local Pickup real payments and real ID checks: the pure rules (no server imports).
 * Each address has one payment environment: the published site takes real payments only, every other address test
 * payments only, and test payments settle only on a separate test backend. Nothing falls back from one to the other.
 */
export type PickupEnv = "sandbox" | "live";

/** May a pickup checkout (or an ID check) START here? Real: only once the Owner opened it. Test: only on the test backend. */
export function pickupGate(mode: "test" | "live", o: { released: boolean; testBackend: boolean }): { environment: PickupEnv; open: boolean } {
  return mode === "live" ? { environment: "live", open: o.released === true && !o.testBackend } : { environment: "sandbox", open: o.testBackend === true };
}

/**
 * May a payment that was already made be SETTLED here? This never depends on the Owner's switch: a buyer who paid
 * while checkout was open must get either their order or their money back, even if checkout closed meanwhile.
 */
export function pickupSettleHere(environment: PickupEnv, o: { liveSite: boolean; testBackend: boolean }): boolean {
  return environment === "live" ? o.liveSite && !o.testBackend : o.testBackend === true;
}

/**
 * A real pickup payment is charged like a Marketplace sale: the seller's earnings go to the seller's own payment
 * account with the payment, and PullBid Live keeps the rest (commission, protection fee, card processing, sales tax).
 * Null when the card would pay less than the seller earns; the payment is then not started.
 */
export function pickupPlatformShare(cardCents: number, sellerEarningsCents: number): number | null {
  if (!Number.isInteger(cardCents) || !Number.isInteger(sellerEarningsCents) || sellerEarningsCents <= 0 || cardCents <= 0) return null;
  const share = cardCents - sellerEarningsCents;
  return share >= 0 ? share : null;
}

/** Compensation Wallet credit on a real pickup may cover the buyer's fee and tax only, so the card always covers the seller's earnings. */
export function pickupLiveCreditCap(protectionFeeCents: number, taxCents: number): number {
  return Math.max(0, Math.floor(protectionFeeCents) + Math.floor(taxCents));
}

const kept = (commission: number, merch: number, refunded: number) => (merch <= 0 ? 0 : Math.max(0, commission - Math.floor((commission * Math.min(refunded, merch)) / merch)));
/** What the seller earns on a pickup after refunds (same rule as the database's pickup_seller_net_cents). */
export function pickupSellerNet(commissionCents: number, merchandiseCents: number, refundedMerchandiseCents: number): number {
  return Math.max(0, merchandiseCents - Math.min(refundedMerchandiseCents, merchandiseCents) - kept(commissionCents, merchandiseCents, refundedMerchandiseCents));
}
/** How much of the seller's earnings must come back to PullBid Live before this much more of the item price is refunded. */
export function pickupSellerTakeBack(c: { commissionCents: number; merchandiseCents: number; refundedMerchandiseCents: number }, refundMerchandiseCents: number): number {
  return pickupSellerNet(c.commissionCents, c.merchandiseCents, c.refundedMerchandiseCents) - pickupSellerNet(c.commissionCents, c.merchandiseCents, c.refundedMerchandiseCents + refundMerchandiseCents);
}

export type IdCheckState = "verified" | "none" | "open" | "processing" | "retry" | "limit" | "closed";
/** Plain words for the ID check provider's reasons to ask again. Unknown codes get one general line. */
export const ID_RETRY_REASONS: Record<string, string> = {
  consent_declined: "You declined the consent screen, so nothing was checked.",
  selfie_face_mismatch: "The selfie didn't match the photo on your ID.",
  selfie_unverified_other: "The selfie couldn't be checked.",
  selfie_manipulated: "The selfie couldn't be accepted.",
  selfie_document_missing_photo: "Your ID's photo couldn't be read.",
  document_expired: "That ID has expired. Use a current ID.",
  document_unverified_other: "Your ID couldn't be read clearly.",
  document_type_not_supported: "That type of ID isn't supported.",
  under_supported_age: "The ID check couldn't be completed for this ID.",
  country_not_supported: "IDs from that country aren't supported.",
  not_finished_in_time: "The ID check wasn't finished in time.",
};
export const idRetryReason = (code: string | null | undefined) => (code && ID_RETRY_REASONS[code]) || "The ID check couldn't be completed.";

/** The expiry date printed on the checked document, as YYYY-MM-DD, or null when the provider gave none or an impossible date. */
export function documentExpiry(d: { day?: number | null; month?: number | null; year?: number | null } | null | undefined): string | null {
  if (!d || !Number.isInteger(d.year) || !Number.isInteger(d.month) || !Number.isInteger(d.day)) return null;
  const y = d.year as number, m = d.month as number, day = d.day as number;
  const t = new Date(Date.UTC(y, m - 1, day));
  if (y < 2000 || y > 2100 || t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== day) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
