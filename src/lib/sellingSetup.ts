// Keeping items in My Vault needs no store. Selling, taking offers or trading does: the member accepts the current
// Seller Agreement and finishes Stripe seller setup first (Owner rule, Dec 27 2026).
import { SELLER_AGREEMENT_VERSION } from "./legal";

export const SELLING_FLAGS = ["accept_trades", "trade_plus_cash", "accept_offers"] as const;
export type SellingFlag = (typeof SELLING_FLAGS)[number];
type Flags = Partial<Record<SellingFlag, boolean | null>>;

/** True when a change switches selling, offers or trading ON. Switching off, or leaving a setting as it was, never asks. */
export function opensSelling(before: Flags | null | undefined, after: Flags): boolean {
  return SELLING_FLAGS.some((k) => after[k] === true && before?.[k] !== true);
}

/** The current agreement version is on record for this member, whether or not they are a seller yet. */
export function sellerAgreementCurrent(p: { seller_agreement_version?: string | null; seller_agreement_review_required?: boolean | null } | null | undefined): boolean {
  return !!p && p.seller_agreement_version === SELLER_AGREEMENT_VERSION && p.seller_agreement_review_required !== true;
}
