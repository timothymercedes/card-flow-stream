import { SELLER_TIERS_ACTIVE } from "./sellerTiers";

/** Introductory seller promotion (pure, client-safe). Not wired into live commission until the owner approves. */
/** The rate enrollments get today, and the rate the Owner set on Dec 17 2026 for enrollments made once the rolling tiers start. */
export const INTRO_PROMO_RATE_TODAY = 0.03;
export const INTRO_PROMO_RATE_REVISED = 0.05;
/** What a new enrollment is charged right now. It changes together with the tiers, because the database default changes in the same package. */
export const INTRO_PROMO_RATE = SELLER_TIERS_ACTIVE ? INTRO_PROMO_RATE_REVISED : INTRO_PROMO_RATE_TODAY;
export const INTRO_PROMO_DAYS = 14;
export const INTRO_PROMO_CAP_CENTS = 300_000; // $3,000
const DAY_MS = 86_400_000;

export type PromoEnrollment = { status: string; activatedAt: string | null; capCents?: number; usedCents: number };

export function promoExpiresAt(activatedAt: string | Date): Date {
  return new Date(new Date(activatedAt).getTime() + INTRO_PROMO_DAYS * DAY_MS);
}

/** Remaining promotional allowance at `at`; 0 when inactive, expired or capped. */
export function promoRemainingCents(e: PromoEnrollment | null, at: Date): number {
  if (!e || e.status !== "active" || !e.activatedAt) return 0;
  const start = new Date(e.activatedAt).getTime();
  if (at.getTime() < start || at.getTime() >= promoExpiresAt(e.activatedAt).getTime()) return 0;
  return Math.max(0, (e.capCents ?? INTRO_PROMO_CAP_CENTS) - Math.max(0, Math.round(e.usedCents)));
}

/**
 * Split one sale: the part inside the remaining allowance is charged the promotional rate; the rest goes to the
 * seller's normal commission, which the caller computes (returned as standardCents for that).
 */
export function splitSaleForPromo(e: PromoEnrollment | null, saleCents: number, at: Date) {
  const sale = Math.max(0, Math.round(saleCents));
  const promoCents = Math.min(sale, promoRemainingCents(e, at));
  return { promoCents, standardCents: sale - promoCents, promoCommissionCents: Math.round(promoCents * INTRO_PROMO_RATE) };
}

/** Refunds/cancellations/returns give back allowance (net-sales cap), never below zero. */
export function usedAfterRefund(usedCents: number, refundedPromoCents: number): number {
  return Math.max(0, Math.round(usedCents) - Math.max(0, Math.round(refundedPromoCents)));
}

/**
 * Owner rule, Dec 17 2026: the limit is "14 days or $3,000 in delivered sales". A paid sale holds its place toward the
 * limit until it is delivered, so the promotional rate never applies to more than the limit. This splits the allowance
 * already in use into the part confirmed by delivery and the part still on the way; it changes no commission.
 */
export function promoDeliveryProgress(sales: readonly { promoCents: number; returnedCents?: number; delivered: boolean }[]): { deliveredCents: number; onTheWayCents: number } {
  let deliveredCents = 0, onTheWayCents = 0;
  for (const s of sales) {
    const net = Math.max(0, Math.round(s.promoCents) - Math.max(0, Math.round(s.returnedCents ?? 0)));
    if (s.delivered) deliveredCents += net; else onTheWayCents += net;
  }
  return { deliveredCents, onTheWayCents };
}

/** Status shown to admins. */
export function promoDisplayStatus(e: PromoEnrollment | null, at: Date): "not_enrolled" | "eligible" | "active" | "cap_reached" | "expired" | "revoked" {
  if (!e) return "not_enrolled";
  if (e.status === "revoked") return "revoked";
  if (e.status !== "active" || !e.activatedAt) return e.status === "expired" ? "expired" : "eligible";
  if (at.getTime() >= promoExpiresAt(e.activatedAt).getTime()) return "expired";
  return promoRemainingCents(e, at) === 0 ? "cap_reached" : "active";
}

/** Plain-language reasons a seller cannot start the promotion (codes come from intro_promo_eligibility). */
export const PROMO_BLOCKER_TEXT: Record<string, string> = {
  no_account: "the account no longer exists",
  seller_not_approved: "not an approved seller yet",
  identity_not_verified: "identity is not verified yet",
  payout_not_ready: "payout setup is not complete",
  has_prior_sales: "already has a successful sale, so is not a new seller",
};
export function promoBlockerMessage(blockers: readonly string[] | undefined): string {
  const parts = (blockers ?? []).map((b) => PROMO_BLOCKER_TEXT[b] ?? b);
  return parts.length ? `This seller can't get the promotion: ${parts.join("; ")}.` : "This seller doesn't qualify for the promotion.";
}
