import { SELLER_TIERS_ACTIVE } from "./sellerTiers";

/** New Seller Launch Promotion (pure, client-safe). The database steps decide every fee; this file states the terms and mirrors the rule for display. */
/** The rate enrollments get today, and the rate the Owner set on Dec 17 2026 for enrollments made once the rolling tiers start. */
export const INTRO_PROMO_RATE_TODAY = 0.03;
export const INTRO_PROMO_RATE_REVISED = 0.05;
/** What a new enrollment is charged right now. It changes together with the tiers, because the database default changes in the same package. */
export const INTRO_PROMO_RATE = SELLER_TIERS_ACTIVE ? INTRO_PROMO_RATE_REVISED : INTRO_PROMO_RATE_TODAY;
/** The guaranteed part of the offer: 14 days counted from the seller's first paid sale (Owner, Dec 22 2026). */
export const INTRO_PROMO_DAYS = 14;
/** After the 14 days the offer continues until this many eligible successful payments exist; delivery is not required. */
export const INTRO_PROMO_MIN_SALES = 15;
/** The absolute limit: it ends the offer inside the 14 days and during an extension alike. */
export const INTRO_PROMO_CAP_CENTS = 300_000; // $3,000
const DAY_MS = 86_400_000;

/** The offer in one sentence and in a few words. Every page states it with these, so no page can describe another offer. */
export const PROMO_SUMMARY = "{{rate}} selling fee from your first paid sale, for at least {{days}} days. If you have fewer than {{sales}} eligible paid sales by then, it continues until you reach {{sales}}. It never covers more than {{cap}} in eligible delivered sales.";
export const PROMO_SHORT = "{{rate}} from your first paid sale for at least {{days}} days, extended until {{sales}} eligible paid sales, up to {{cap}}";

/**
 * An enrollment as the screens see it. The database decides every fee (intro_promo_open); this mirrors its rule for display.
 * firstSaleAt empty with minimumEndsAt set is an enrollment approved under the earlier rule: 14 days from approval, no extension.
 */
export type PromoEnrollment = { status: string; activatedAt: string | null; capCents?: number; usedCents: number; firstSaleAt?: string | null; minimumEndsAt?: string | null; completedSales?: number; minSales?: number };
export type PromoPhase = "awaiting_first_sale" | "minimum" | "extended" | "ended";

export function promoExpiresAt(firstSaleAt: string | Date): Date {
  return new Date(new Date(firstSaleAt).getTime() + INTRO_PROMO_DAYS * DAY_MS);
}

/** Where the offer period stands at `at`, leaving the $3,000 limit aside (promoRemainingCents applies it). */
export function promoPhase(e: PromoEnrollment | null, at: Date): PromoPhase {
  if (!e || e.status !== "active" || !e.activatedAt || at.getTime() < new Date(e.activatedAt).getTime()) return "ended";
  if (!e.firstSaleAt) return e.minimumEndsAt ? (at.getTime() < new Date(e.minimumEndsAt).getTime() ? "minimum" : "ended") : "awaiting_first_sale";
  if (at.getTime() < new Date(e.minimumEndsAt ?? promoExpiresAt(e.firstSaleAt)).getTime()) return "minimum";
  return (e.completedSales ?? 0) < (e.minSales ?? INTRO_PROMO_MIN_SALES) ? "extended" : "ended";
}

/** Remaining promotional allowance at `at`; 0 when inactive, ended or capped. */
export function promoRemainingCents(e: PromoEnrollment | null, at: Date): number {
  if (!e || promoPhase(e, at) === "ended") return 0;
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
 * Owner rule, Dec 17 2026, kept on Dec 22 2026: $3,000 in delivered sales is the absolute limit. A paid sale holds its place toward the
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

/** Status shown to the seller and to staff. */
export type PromoDisplayStatus = "not_enrolled" | "eligible" | "awaiting_first_sale" | "active" | "extended" | "cap_reached" | "expired" | "revoked";
export function promoDisplayStatus(e: PromoEnrollment | null, at: Date): PromoDisplayStatus {
  if (!e) return "not_enrolled";
  if (e.status === "revoked") return "revoked";
  if (e.status === "completed") return "cap_reached";
  if (e.status !== "active" || !e.activatedAt) return e.status === "expired" ? "expired" : "eligible";
  const phase = promoPhase(e, at);
  if (phase === "ended") return "expired";
  if (promoRemainingCents(e, at) === 0) return "cap_reached";
  return phase === "minimum" ? "active" : phase;
}

/** Whole days left of the guaranteed 14; null before the first paid sale, 0 once they have passed. */
export function promoDaysRemaining(e: PromoEnrollment | null, at: Date): number | null {
  const end = e?.firstSaleAt ? (e.minimumEndsAt ?? promoExpiresAt(e.firstSaleAt).toISOString()) : e?.minimumEndsAt;
  return end ? Math.max(0, Math.ceil((new Date(end).getTime() - at.getTime()) / DAY_MS)) : null;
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
