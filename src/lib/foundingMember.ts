/**
 * Founder Program rules (consolidated; Owner-approved for the draft Dec 12 2026; default OFF).
 * Pure calculations only: nothing here reads or writes data, awards spins or moves money. The database steps in
 * drizzle/migrations/0204_founder_program.sql decide every real result; these functions mirror them for screens and
 * are checked against the same figures the database rehearsal uses (release-candidates/founder-program).
 */
export type FounderTier = "diamond" | "gold" | "silver";
export type FounderStatus = "active" | "grace" | "suspended" | "final_warning" | "terminated" | "fraud_hold";

export const FOUNDING_SPOTS = 1000;
export const FOUNDER_TIERS: Record<FounderTier, { firstRank: number; lastRank: number; spins: number; referralBps: number; earlyAccess: boolean }> = {
  diamond: { firstRank: 1, lastRank: 100, spins: 3, referralBps: 1000, earlyAccess: true },
  gold: { firstRank: 101, lastRank: 500, spins: 2, referralBps: 750, earlyAccess: true },
  silver: { firstRank: 501, lastRank: 1000, spins: 1, referralBps: 500, earlyAccess: false },
};
/** Founders and company savings together never take more than 10% of the commission finally kept on a sale. */
export const FOUNDER_MAX_COMBINED_BPS = 1000;
/** Draft defaults pending the Owner's final review; the live values are the program settings. */
export const FOUNDER_DEFAULTS = {
  monthlyCapCents: 50_000, withdrawalMinCents: 2_500, holdDays: 30,
  qualifyReferrals: 5, qualifyPurchasers: 2, qualifySellers: 2, qualifySalesCents: 250_000,
  conversionDays: 90, referralExpiryDays: 120, terminationNoticeDays: 30, agreementNoticeDays: 30,
} as const;
export const FOUNDER_TIME_ZONE = "America/New_York";

/** Tier for a founder number; null outside 1..1000. */
export function founderTierForRank(rank: number): FounderTier | null {
  if (!Number.isInteger(rank) || rank < 1 || rank > FOUNDING_SPOTS) return null;
  return rank <= FOUNDER_TIERS.diamond.lastRank ? "diamond" : rank <= FOUNDER_TIERS.gold.lastRank ? "gold" : "silver";
}
/** True count of spots left; never negative, never invented. */
export function foundingSpotsLeft(assigned: number): number {
  return Math.max(0, FOUNDING_SPOTS - Math.max(0, Math.floor(assigned)));
}

/** The commission PullBid Live finally keeps on a sale, after credits to the seller and refunds (rounded against the program). */
export function finalCommissionCents(o: { commissionCents: number; saleCents: number; refundedCents?: number; sellerCreditsCents?: number; ended?: boolean }): number {
  if (o.ended) return 0;
  let c = Math.max(0, Math.floor(o.commissionCents) - Math.max(0, Math.ceil(o.sellerCreditsCents ?? 0)));
  const refunded = Math.min(o.saleCents, Math.max(0, o.refundedCents ?? 0));
  if (refunded > 0 && o.saleCents > 0) c -= Math.ceil((c * refunded) / o.saleCents);
  return Math.max(0, c);
}

/** How one attributed side stood at the payment moment. "excluded" (self, related or fraudulent) counts as no attribution at all. */
export type SideState = "eligible" | "expired_referral" | "founder_ineligible" | "excluded";
export type SaleSide = { founderId: string; tier: FounderTier; state: SideState } | null;
export type SideShare = { founderId: string | null; shareCents: number; to: "founder" | "company" | "none"; reason: "over_cap" | "referral_expired" | "founder_ineligible" | null };

const valid = (s: SaleSide): s is { founderId: string; tier: FounderTier; state: Exclude<SideState, "excluded"> } => !!s && s.state !== "excluded";

/**
 * Shares on one sale before the monthly limit. Two different founders: half of each one's own tier share. The same founder on
 * both sides: one full share (carried on the seller side). One side only: the full share. A side that cannot earn (founder not
 * eligible, referral expired) sends its share to company savings; it is never given to the other founder. Integer cents, rounded down.
 */
export function splitSale(finalCommission: number, buyer: SaleSide, seller: SaleSide): { buyer: SideShare; seller: SideShare } {
  const c = Math.max(0, Math.floor(finalCommission));
  const none: SideShare = { founderId: null, shareCents: 0, to: "none", reason: null };
  const b = valid(buyer) ? buyer : null, s = valid(seller) ? seller : null;
  let left = Math.floor((c * FOUNDER_MAX_COMBINED_BPS) / 10_000);
  const share = (side: { founderId: string; tier: FounderTier; state: Exclude<SideState, "excluded"> }, divisor: number): SideShare => {
    const cents = Math.min(left, Math.floor((c * FOUNDER_TIERS[side.tier].referralBps) / (10_000 * divisor)));
    left -= cents;
    if (side.state === "eligible") return { founderId: side.founderId, shareCents: cents, to: cents > 0 ? "founder" : "none", reason: null };
    return { founderId: side.founderId, shareCents: cents, to: cents > 0 ? "company" : "none", reason: side.state === "expired_referral" ? "referral_expired" : "founder_ineligible" };
  };
  if (b && s && b.founderId === s.founderId) {
    const state: Exclude<SideState, "excluded"> = b.state === "eligible" || s.state === "eligible" ? "eligible" : b.state === "founder_ineligible" || s.state === "founder_ineligible" ? "founder_ineligible" : "expired_referral";
    return { buyer: none, seller: share({ ...s, state }, 1) };
  }
  const divisor = b && s ? 2 : 1;
  const sellerShare = s ? share(s, divisor) : none;   // seller side first, exactly as the database does
  const buyerShare = b ? share(b, divisor) : none;
  return { buyer: buyerShare, seller: sellerShare };
}

/** Part of a share that fits under the monthly limit; the rest is never earned and goes to company savings. No rollover. */
export function applyMonthlyCap(earnedThisMonthCents: number, shareCents: number, capCents: number = FOUNDER_DEFAULTS.monthlyCapCents): { earnedCents: number; overCapCents: number } {
  const room = Math.max(0, capCents - Math.max(0, earnedThisMonthCents));
  const earnedCents = Math.min(Math.max(0, shareCents), room);
  return { earnedCents, overCapCents: Math.max(0, shareCents) - earnedCents };
}

/** The Eastern calendar month a moment belongs to, as YYYY-MM. */
export function founderMonth(at: string | Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: FOUNDER_TIME_ZONE, year: "numeric", month: "2-digit" }).formatToParts(new Date(at));
  return `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}`;
}

/** A referral side expires for good when 120 full days pass without a purchase (or a sale) by that member. */
export function referralSideExpired(lastActivityOrAttribution: string | Date, at: string | Date, days: number = FOUNDER_DEFAULTS.referralExpiryDays): boolean {
  return new Date(at).getTime() >= new Date(lastActivityOrAttribution).getTime() + days * 86_400_000;
}
/** Warning stage for an inactive referral: 1 at 30 days, 2 at 60, 3 at 90. */
export function inactivityStage(lastActivityOrAttribution: string | Date, at: string | Date): 0 | 1 | 2 | 3 {
  const d = Math.floor((new Date(at).getTime() - new Date(lastActivityOrAttribution).getTime()) / 86_400_000);
  return d >= 90 ? 3 : d >= 60 ? 2 : d >= 30 ? 1 : 0;
}

export type MonthMetrics = { newReferrals: number; purchasers: number; sellers: number; salesCents: number; convertedRecently: boolean };
/** Monthly requirement: (5 new referrals with 2 buyers) OR (2 referred sellers with a completed sale) OR ($2,500 referred sales), and a new converting referral within 90 days. */
export function monthQualifies(m: MonthMetrics, s: { qualifyReferrals: number; qualifyPurchasers: number; qualifySellers: number; qualifySalesCents: number } = FOUNDER_DEFAULTS): boolean {
  return m.convertedRecently && ((m.newReferrals >= s.qualifyReferrals && m.purchasers >= s.qualifyPurchasers) || m.sellers >= s.qualifySellers || m.salesCents >= s.qualifySalesCents);
}
/** Status after a month closes, from the number of months missed in a row (0 = qualified). The fourth miss ends participation only once the notice period has run. */
export function statusAfterMonth(missedInARow: number): Exclude<FounderStatus, "fraud_hold"> {
  return missedInARow <= 0 ? "active" : missedInARow === 1 ? "grace" : missedInARow === 2 ? "suspended" : missedInARow === 3 ? "final_warning" : "terminated";
}
/** Earliest moment financial participation can end after a final warning: the start of the month after next, and never less than the notice period. */
export function terminationEffectiveAt(noticeAt: string | Date, monthAfterNextStart: string | Date, noticeDays: number = FOUNDER_DEFAULTS.terminationNoticeDays): Date {
  return new Date(Math.max(new Date(monthAfterNextStart).getTime(), new Date(noticeAt).getTime() + noticeDays * 86_400_000));
}
export function canEarn(status: FounderStatus, agreementAccepted: boolean): boolean {
  return (status === "active" || status === "grace" || status === "fraud_hold") && agreementAccepted;
}

/** Earnings become available 30 days after the later of verified delivery and final commission reconciliation. */
export function rewardAvailableAt(deliveredAt: string | Date | null, reconciledAt: string | Date | null, holdDays: number = FOUNDER_DEFAULTS.holdDays): Date | null {
  if (!deliveredAt || !reconciledAt) return null;
  return new Date(Math.max(new Date(deliveredAt).getTime(), new Date(reconciledAt).getTime()) + holdDays * 86_400_000);
}
/** $25 minimum, waived only for the whole remaining balance once financial participation has ended and nothing is pending. */
export function withdrawalCheck(o: { amountCents: number; availableCents: number; pendingCents: number; terminated: boolean; minCents?: number }): "ok" | "final_payout" | "insufficient" | "below_minimum" {
  if (!(o.amountCents > 0) || o.amountCents > o.availableCents) return "insufficient";
  if (o.terminated && o.amountCents === o.availableCents && o.pendingCents === 0) return "final_payout";
  return o.amountCents >= (o.minCents ?? FOUNDER_DEFAULTS.withdrawalMinCents) ? "ok" : "below_minimum";
}
export const founderMoney = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const FOUNDER_STATUS_LABEL: Record<FounderStatus, string> = {
  active: "Active", grace: "Grace month", suspended: "Earnings paused", final_warning: "Final warning", terminated: "Financial participation ended", fraud_hold: "Under review",
};
export const FOUNDER_TIER_LABEL: Record<FounderTier, string> = { diamond: "Diamond", gold: "Gold", silver: "Silver" };
