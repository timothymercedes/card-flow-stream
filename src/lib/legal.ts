import type { User } from "@supabase/supabase-js";

export const REQUIRED_LEGAL_VERSION = "1.2";
/** 1.1 (Dec 18 2026): 100% payout rule with temporary, appealable reductions. Covers the Seller Agreement and the Seller & Host Agreement. */
/** 1.2 (Dec 22 2026): selling fee set by the seven seller tiers instead of the weekly commission; first-time seller offer 5%. */
export const SELLER_AGREEMENT_VERSION = "1.2";

export type SellerAgreementState = "not_seller" | "accepted" | "first_time" | "update";

/**
 * What a member must do about the seller agreements. Buyers are never asked. A seller accepts each version once:
 * "first_time" has no acceptance on record, "update" accepted an earlier version (or staff asked for a review).
 */
export function sellerAgreementState(p: { is_seller?: boolean | null; seller_status?: string | null; seller_agreement_version?: string | null; seller_agreement_review_required?: boolean | null } | null | undefined): SellerAgreementState {
  if (!p || !(p.is_seller === true || p.seller_status === "approved" || p.seller_status === "pending")) return "not_seller";
  if (!p.seller_agreement_version) return "first_time";
  if (p.seller_agreement_version !== SELLER_AGREEMENT_VERSION || p.seller_agreement_review_required === true) return "update";
  return "accepted";
}

export const REQUIRED_LEGAL_DOCS = ["tos", "community_guidelines", "age_18_plus", "important_notice"] as const;

export function hasCompletedRequiredAgreementsFromMetadata(user: User | null | undefined) {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  return (
    meta.age_verified === true &&
    meta.tos_accepted === true &&
    meta.guidelines_accepted === true &&
    meta.agreements_version === REQUIRED_LEGAL_VERSION &&
    meta.agreements_review_required !== true
  );
}

export function legalAcceptanceMetadata() {
  const acceptedAt = new Date().toISOString();
  return {
    age_verified: true,
    age_verified_at: acceptedAt,
    tos_accepted: true,
    tos_accepted_at: acceptedAt,
    guidelines_accepted: true,
    guidelines_accepted_at: acceptedAt,
    important_notice_accepted: true,
    important_notice_accepted_at: acceptedAt,
    agreements_version: REQUIRED_LEGAL_VERSION,
    agreements_completed_at: acceptedAt,
    agreements_review_required: false,
  };
}
