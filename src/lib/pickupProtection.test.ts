import { describe, expect, it } from "vitest";
import * as p from "./pickupProtection";

describe("Local Pickup Protection — the Owner's approved figures", () => {
  it("buyer protection fee is 2% of merchandise, at most $10, with no minimum", () => {
    expect(p.pickupProtectionFeeCents(20_000)).toBe(400);
    expect(p.pickupProtectionFeeCents(50_000)).toBe(1_000);
    expect(p.pickupProtectionFeeCents(250_000)).toBe(1_000);
    expect(p.pickupProtectionFeeCents(100)).toBe(2);
    expect(p.pickupProtectionFeeCents(20)).toBe(0);
  });
  it("confirmed no-show penalty is 5% of merchandise, at most $15", () => {
    expect(p.noShowPenaltyCents(20_000)).toBe(1_000);
    expect(p.noShowPenaltyCents(30_000)).toBe(1_500);
    expect(p.noShowPenaltyCents(90_000)).toBe(1_500);
  });
  it("collected penalties go 80% to the affected member and 20% to PullBid Live, never 100%", () => {
    expect(p.splitCollectedPenalty(1_000)).toEqual({ compensationCents: 800, revenueCents: 200 });
    expect(p.splitCollectedPenalty(1_500)).toEqual({ compensationCents: 1_200, revenueCents: 300 });
  });
  it("$200 buyer no-show: $10 penalty, the $4 fee counts toward it, $6 more is kept, merchandise refund $194, seller $8, PullBid Live $2", () => {
    expect(p.buyerNoShowSettlement(20_000, 400)).toEqual({
      penaltyCents: 1_000, feeAppliedCents: 400, extraDeductionCents: 600, merchandiseRefundCents: 19_400,
      protectionFeeRefundCents: 0, compensationCents: 800, revenueCents: 200,
    });
  });
  it("the fee and the penalty never stack: what the buyer loses in total is exactly the penalty", () => {
    for (const merch of [500, 4_000, 20_000, 30_000, 75_000, 500_000]) {
      const fee = p.pickupProtectionFeeCents(merch), s = p.buyerNoShowSettlement(merch, fee);
      expect(merch + fee - s.merchandiseRefundCents - s.protectionFeeRefundCents).toBe(s.penaltyCents);
    }
  });
  it("$30 of shipped Marketplace sales plus $20 of Live sales reaches the $50 threshold: one $5 fee", () => {
    expect(p.sellerVerificationFeeDueCents({ shippedMarketplaceCents: 3_000, liveCents: 2_000, alreadyCharged: false })).toBe(500);
    expect(p.sellerVerificationFeeDueCents({ shippedMarketplaceCents: 3_000, liveCents: 1_900, alreadyCharged: false })).toBe(0);
  });
  it("a seller is never charged the verification fee twice, and pickup-only sellers ($0 shipped and Live) owe nothing", () => {
    expect(p.sellerVerificationFeeDueCents({ shippedMarketplaceCents: 90_000, liveCents: 90_000, alreadyCharged: true })).toBe(0);
    expect(p.sellerVerificationFeeDueCents({ shippedMarketplaceCents: 0, liveCents: 0, alreadyCharged: false })).toBe(0);
  });
  it("debt owed to PullBid Live comes out of earnings first and a payout is never negative", () => {
    expect(p.payoutAfterDebt(5_000, 1_500)).toEqual({ payableCents: 3_500, recoveredCents: 1_500, debtLeftCents: 0 });
    expect(p.payoutAfterDebt(500, 1_500)).toEqual({ payableCents: 0, recoveredCents: 500, debtLeftCents: 1_000 });
  });
  it("arrival needs a reading within 300 feet, 30 metres accuracy and 60 seconds old", () => {
    expect(p.arrivalProblem({ distanceFt: 300, accuracyM: 30, readingAgeS: 60 })).toBeNull();
    expect(p.arrivalProblem({ distanceFt: 301, accuracyM: 10, readingAgeS: 5 })).toBe("too_far");
    expect(p.arrivalProblem({ distanceFt: 50, accuracyM: 31, readingAgeS: 5 })).toBe("inaccurate");
    expect(p.arrivalProblem({ distanceFt: 50, accuracyM: 10, readingAgeS: 61 })).toBe("stale");
    expect(p.arrivalProblem({ distanceFt: 50, accuracyM: null, readingAgeS: 5 })).toBe("inaccurate");
  });
  it("leaving is detected beyond 500 feet", () => {
    expect(p.hasLeftMeetingArea(500)).toBe(false);
    expect(p.hasLeftMeetingArea(501)).toBe(true);
  });
  it("measures distance in feet", () => {
    const d = p.distanceFeet({ latitude: 42.8864, longitude: -78.8784 }, { latitude: 42.8875, longitude: -78.8784 });
    expect(Math.round(d)).toBeGreaterThanOrEqual(399);
    expect(Math.round(d)).toBeLessThanOrEqual(403);
  });
  it("the address is released 10 minutes before the appointment", () => {
    expect(p.addressReleaseAt(new Date("2026-12-12T18:00:00Z")).toISOString()).toBe("2026-12-12T17:50:00.000Z");
  });
  it("a no-show can be reported after the 15-minute grace period, or 30 minutes when the 15-minute coordination extension was used", () => {
    const start = new Date("2026-12-12T18:00:00Z");
    expect(p.noShowReportableAt(start, false).toISOString()).toBe("2026-12-12T18:15:00.000Z");
    expect(p.noShowReportableAt(start, true).toISOString()).toBe("2026-12-12T18:30:00.000Z");
  });
  it("pickup is due within 7 days of payment, 14 at most when both agree", () => {
    const paid = new Date("2026-12-10T12:00:00Z");
    expect(p.pickupDeadline(paid, false).toISOString()).toBe("2026-12-17T12:00:00.000Z");
    expect(p.pickupDeadline(paid, true).toISOString()).toBe("2026-12-24T12:00:00.000Z");
  });
  it("one free reschedule each, with at least 12 hours' notice", () => {
    const start = new Date("2026-12-12T18:00:00Z");
    expect(p.canRescheduleFree(start, new Date("2026-12-12T06:00:00Z"), false)).toBe(true);
    expect(p.canRescheduleFree(start, new Date("2026-12-12T06:00:01Z"), false)).toBe(false);
    expect(p.canRescheduleFree(start, new Date("2026-12-11T06:00:00Z"), true)).toBe(false);
  });
  it("first strike warns, second is a final warning, third suspends Local Pickup", () => {
    expect([0, 1, 2, 3, 4].map(p.strikeOutcome)).toEqual(["none", "warning", "final_warning", "suspended", "suspended"]);
  });
  it("earnings become eligible four hours after the handover", () => { expect(p.PAYOUT_ELIGIBLE_HOURS).toBe(4); });
});
