/**
 * Local Pickup Protection figures (pure, client-safe). These are the Owner's approved values (Dec 10 2026);
 * the database copy in release-candidates/local-pickup-protection decides, this file only shows and explains.
 * Money is whole cents.
 */
export const PICKUP_FEE_RATE = 0.02;
export const PICKUP_FEE_CAP_CENTS = 1_000; // $10, no minimum
export const NO_SHOW_RATE = 0.05;
export const NO_SHOW_CAP_CENTS = 1_500; // $15
export const COMPENSATION_SHARE = 0.8; // affected member, as wallet credit; the rest is PullBid Live revenue
export const SELLER_VERIFICATION_FEE_CENTS = 500;
export const SELLER_VERIFICATION_THRESHOLD_CENTS = 5_000;
export const ARRIVAL_RADIUS_FT = 300;
export const DEPARTURE_RADIUS_FT = 500;
export const MAX_GPS_ACCURACY_M = 30;
export const MAX_READING_AGE_S = 60;
export const GRACE_MINUTES = 15;
export const COORDINATION_MINUTES = 15;
export const ADDRESS_RELEASE_MINUTES = 10;
export const SCHEDULE_DAYS = 7;
export const MAX_EXTENSION_DAYS = 14;
export const RESCHEDULE_NOTICE_HOURS = 12;
export const NO_SHOW_RESPONSE_HOURS = 24;
export const STRIKE_LIMIT = 3;
export const PAYOUT_ELIGIBLE_HOURS = 4;

const cents = (n: number) => Math.max(0, Math.round(n));

/** Buyer protection fee on the merchandise subtotal: 2%, at most $10, no minimum. */
export function pickupProtectionFeeCents(merchandiseCents: number): number {
  return Math.min(PICKUP_FEE_CAP_CENTS, Math.round(cents(merchandiseCents) * PICKUP_FEE_RATE));
}

/** Confirmed no-show penalty on the merchandise subtotal: 5%, at most $15. */
export function noShowPenaltyCents(merchandiseCents: number): number {
  return Math.min(NO_SHOW_CAP_CENTS, Math.round(cents(merchandiseCents) * NO_SHOW_RATE));
}

/** Collected penalty money: 80% to the affected member as wallet credit, 20% to PullBid Live. */
export function splitCollectedPenalty(collectedCents: number): { compensationCents: number; revenueCents: number } {
  const collected = cents(collectedCents);
  const compensationCents = Math.round(collected * COMPENSATION_SHARE);
  return { compensationCents, revenueCents: collected - compensationCents };
}

/** Confirmed buyer no-show: the protection fee already paid counts toward the penalty; tax is refunded separately in full. */
export function buyerNoShowSettlement(merchandiseCents: number, protectionFeePaidCents: number) {
  const merchandise = cents(merchandiseCents);
  const penaltyCents = noShowPenaltyCents(merchandise);
  const feeAppliedCents = Math.min(cents(protectionFeePaidCents), penaltyCents);
  const extraDeductionCents = penaltyCents - feeAppliedCents;
  return {
    penaltyCents, feeAppliedCents, extraDeductionCents,
    merchandiseRefundCents: merchandise - extraDeductionCents,
    protectionFeeRefundCents: cents(protectionFeePaidCents) - feeAppliedCents,
    ...splitCollectedPenalty(penaltyCents),
  };
}

/** The one-time $5 seller fee: owed once shipped Marketplace plus Live sales reach $50. Pickup sales never count. */
export function sellerVerificationFeeDueCents(s: { shippedMarketplaceCents: number; liveCents: number; alreadyCharged: boolean }): number {
  if (s.alreadyCharged) return 0;
  return cents(s.shippedMarketplaceCents) + cents(s.liveCents) >= SELLER_VERIFICATION_THRESHOLD_CENTS ? SELLER_VERIFICATION_FEE_CENTS : 0;
}

/** What is paid out after debt owed to PullBid Live is taken from the earnings, and what debt is left. */
export function payoutAfterDebt(earningsCents: number, debtCents: number): { payableCents: number; recoveredCents: number; debtLeftCents: number } {
  const earnings = cents(earningsCents), debt = cents(debtCents);
  const recoveredCents = Math.min(earnings, debt);
  return { payableCents: earnings - recoveredCents, recoveredCents, debtLeftCents: debt - recoveredCents };
}

export type LatLng = { latitude: number; longitude: number };
/** Straight-line distance in feet (haversine). */
export function distanceFeet(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * (6_371_008.8 / 0.3048) * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type ArrivalProblem = "inaccurate" | "stale" | "too_far";
/** Why a location reading cannot count as arriving, or null when it can. A problem is information, never a penalty. */
export function arrivalProblem(r: { distanceFt: number; accuracyM: number | null; readingAgeS: number | null }): ArrivalProblem | null {
  if (r.accuracyM == null || !(r.accuracyM <= MAX_GPS_ACCURACY_M)) return "inaccurate";
  if (r.readingAgeS == null || !(r.readingAgeS <= MAX_READING_AGE_S)) return "stale";
  return r.distanceFt <= ARRIVAL_RADIUS_FT ? null : "too_far";
}
export function hasLeftMeetingArea(distanceFt: number): boolean { return distanceFt > DEPARTURE_RADIUS_FT; }

const MIN = 60_000, DAY = 86_400_000;
/** When the exact address may first be shown (both liveness checks are still required). */
export function addressReleaseAt(startsAt: Date): Date { return new Date(startsAt.getTime() - ADDRESS_RELEASE_MINUTES * MIN); }
/** Earliest moment a no-show may be reported: 15 minutes after the start, 30 if "can't find each other" was used. */
export function noShowReportableAt(startsAt: Date, coordinationUsed: boolean): Date {
  return new Date(startsAt.getTime() + (GRACE_MINUTES + (coordinationUsed ? COORDINATION_MINUTES : 0)) * MIN);
}
/** Pickup must happen within 7 days of payment, or 14 when both people agree to more time. */
export function pickupDeadline(paidAt: Date, bothAgreedExtension: boolean): Date {
  return new Date(paidAt.getTime() + (bothAgreedExtension ? MAX_EXTENSION_DAYS : SCHEDULE_DAYS) * DAY);
}
export function canRescheduleFree(startsAt: Date, now: Date, alreadyUsed: boolean): boolean {
  return !alreadyUsed && startsAt.getTime() - now.getTime() >= RESCHEDULE_NOTICE_HOURS * 3_600_000;
}
/** 1 = official warning, 2 = final warning, 3 or more = Local Pickup suspended pending Owner/Admin review. */
export function strikeOutcome(confirmedStrikes: number): "none" | "warning" | "final_warning" | "suspended" {
  if (confirmedStrikes >= STRIKE_LIMIT) return "suspended";
  return confirmedStrikes === STRIKE_LIMIT - 1 ? "final_warning" : confirmedStrikes >= 1 ? "warning" : "none";
}
