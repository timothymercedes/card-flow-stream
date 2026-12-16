import { describe, expect, it } from "vitest";
import { applyMonthlyCap, canEarn, finalCommissionCents, founderMonth, founderTierForRank, foundingSpotsLeft, FOUNDER_TIERS, inactivityStage, monthQualifies, referralSideExpired, rewardAvailableAt, splitSale, statusAfterMonth, terminationEffectiveAt, withdrawalCheck, type SaleSide } from "./foundingMember";

const side = (founderId: string, tier: "diamond" | "gold" | "silver", state: "eligible" | "expired_referral" | "founder_ineligible" | "excluded" = "eligible"): SaleSide => ({ founderId, tier, state });
const cents = (r: ReturnType<typeof splitSale>) => `${r.buyer.shareCents}:${r.buyer.to}/${r.seller.shareCents}:${r.seller.to}`;

describe("Founder tiers", () => {
  it("Diamond is 1-100, Gold 101-500, Silver 501-1000", () => {
    expect([1, 100, 101, 500, 501, 1000].map(founderTierForRank)).toEqual(["diamond", "diamond", "gold", "gold", "silver", "silver"]);
  });
  it("nobody outside the first 1,000 is a founder", () => {
    expect([0, 1001, -3, 2.5, NaN].map(founderTierForRank)).toEqual([null, null, null, null, null]);
  });
  it("spins are 3, 2 and 1; rates are 10%, 7.5% and 5%", () => {
    expect([FOUNDER_TIERS.diamond.spins, FOUNDER_TIERS.gold.spins, FOUNDER_TIERS.silver.spins]).toEqual([3, 2, 1]);
    expect([FOUNDER_TIERS.diamond.referralBps, FOUNDER_TIERS.gold.referralBps, FOUNDER_TIERS.silver.referralBps]).toEqual([1000, 750, 500]);
  });
  it("the remaining-spots counter is the true figure and stops at zero", () => {
    expect([0, 999, 1000, 1200].map(foundingSpotsLeft)).toEqual([1000, 1, 0, 0]);
  });
});

describe("Shares of the final commission (same figures as the database rehearsal)", () => {
  it("one side only earns the full tier share, rounded down", () => {
    expect(cents(splitSale(500, null, side("d", "diamond")))).toBe("0:none/50:founder");
    expect(cents(splitSale(500, side("g", "gold"), null))).toBe("37:founder/0:none");
    expect(cents(splitSale(500, side("s", "silver"), null))).toBe("25:founder/0:none");
    expect(cents(splitSale(333, side("g", "gold"), null))).toBe("24:founder/0:none");
  });
  it("two different founders each get half of their own tier share", () => {
    expect(cents(splitSale(500, side("d", "diamond"), side("s", "silver")))).toBe("25:founder/12:founder");
    expect(cents(splitSale(333, side("g1", "gold"), side("g2", "gold")))).toBe("12:founder/12:founder");
    expect(cents(splitSale(999, side("d1", "diamond"), side("d2", "diamond")))).toBe("49:founder/49:founder");
  });
  it("the same founder on both sides earns one full share, not two", () => {
    expect(cents(splitSale(500, side("d", "diamond"), side("d", "diamond")))).toBe("0:none/50:founder");
  });
  it("never more than 10% of the commission in total", () => {
    for (const c of [1, 9, 10, 99, 333, 999, 12345, 499900]) {
      const r = splitSale(c, side("d1", "diamond"), side("d2", "diamond"));
      expect(r.buyer.shareCents + r.seller.shareCents).toBeLessThanOrEqual(Math.floor(c / 10));
    }
  });
  it("a side that cannot earn sends its share to company savings; the other founder still gets only half", () => {
    const r = splitSale(500, side("s", "silver"), side("d", "diamond", "founder_ineligible"));
    expect(cents(r)).toBe("12:founder/25:company");
    expect(r.seller.reason).toBe("founder_ineligible");
    expect(splitSale(500, side("g", "gold", "expired_referral"), null).buyer).toMatchObject({ shareCents: 37, to: "company", reason: "referral_expired" });
  });
  it("a fraudulent, self or related attribution is no attribution: nothing for it, and the genuine side stands alone", () => {
    expect(cents(splitSale(500, side("g", "gold", "excluded"), side("s", "silver")))).toBe("0:none/25:founder");
    expect(cents(splitSale(500, side("g", "gold", "excluded"), null))).toBe("0:none/0:none");
  });
  it("no commission, no share", () => {
    expect(cents(splitSale(0, side("d", "diamond"), side("s", "silver")))).toBe("0:none/0:none");
    expect(cents(splitSale(9, side("g", "gold"), null))).toBe("0:none/0:none");
  });
  it("the final commission is after seller credits and refunds, rounded against the program", () => {
    expect(finalCommissionCents({ commissionCents: 1000, saleCents: 20000 })).toBe(1000);
    expect(finalCommissionCents({ commissionCents: 1000, saleCents: 20000, refundedCents: 5000 })).toBe(750);
    expect(finalCommissionCents({ commissionCents: 1000, saleCents: 20000, sellerCreditsCents: 300 })).toBe(700);
    expect(finalCommissionCents({ commissionCents: 1000, saleCents: 20000, refundedCents: 20000 })).toBe(0);
    expect(finalCommissionCents({ commissionCents: 1000, saleCents: 20000, ended: true })).toBe(0);
    expect(finalCommissionCents({ commissionCents: 333, saleCents: 1000, refundedCents: 333 })).toBe(222);
  });
});

describe("Monthly limit and Eastern months", () => {
  it("$500 a month, the rest is not earned, nothing rolls over", () => {
    expect(applyMonthlyCap(49_990, 50)).toEqual({ earnedCents: 10, overCapCents: 40 });
    expect(applyMonthlyCap(50_000, 50)).toEqual({ earnedCents: 0, overCapCents: 50 });
    expect(applyMonthlyCap(0, 50)).toEqual({ earnedCents: 50, overCapCents: 0 });
  });
  it("a month is the Eastern calendar month, across daylight saving", () => {
    expect(founderMonth("2030-11-01T03:59:59Z")).toBe("2030-10");   // Oct 31 23:59:59 EDT
    expect(founderMonth("2030-11-01T04:00:00Z")).toBe("2030-11");   // Nov 1 00:00:00 EDT
    expect(founderMonth("2031-01-01T04:59:59Z")).toBe("2030-12");   // Dec 31 23:59:59 EST
    expect(founderMonth("2031-01-01T05:00:00Z")).toBe("2031-01");
  });
});

describe("Participation, inactivity and release", () => {
  const m = { newReferrals: 0, purchasers: 0, sellers: 0, salesCents: 0, convertedRecently: true };
  it("any one of the three ways qualifies, and only with a recent converting referral", () => {
    expect(monthQualifies({ ...m, newReferrals: 5, purchasers: 2 })).toBe(true);
    expect(monthQualifies({ ...m, newReferrals: 5, purchasers: 1 })).toBe(false);
    expect(monthQualifies({ ...m, sellers: 2 })).toBe(true);
    expect(monthQualifies({ ...m, salesCents: 250_000 })).toBe(true);
    expect(monthQualifies({ ...m, salesCents: 249_999 })).toBe(false);
    expect(monthQualifies({ ...m, salesCents: 250_000, convertedRecently: false })).toBe(false);
  });
  it("one missed month is grace, two pause earnings, three is the final warning, four ends participation", () => {
    expect([0, 1, 2, 3, 4, 7].map(statusAfterMonth)).toEqual(["active", "grace", "suspended", "final_warning", "terminated", "terminated"]);
    expect([canEarn("active", true), canEarn("grace", true), canEarn("suspended", true), canEarn("final_warning", true), canEarn("terminated", true), canEarn("active", false)]).toEqual([true, true, false, false, false, false]);
  });
  it("termination is never sooner than 30 days after the notice (February case)", () => {
    expect(terminationEffectiveAt("2031-02-01T05:00:00Z", "2031-03-01T05:00:00Z").toISOString()).toBe("2031-03-03T05:00:00.000Z");
    expect(terminationEffectiveAt("2030-12-01T05:00:00Z", "2031-01-01T05:00:00Z").toISOString()).toBe("2031-01-01T05:00:00.000Z");
  });
  it("a referral side expires at exactly 120 days, with warnings at 30, 60 and 90", () => {
    const t0 = "2030-10-20T14:00:00Z";
    expect(referralSideExpired(t0, new Date(Date.parse(t0) + 120 * 86_400_000 - 1000))).toBe(false);
    expect(referralSideExpired(t0, new Date(Date.parse(t0) + 120 * 86_400_000))).toBe(true);
    expect([29, 30, 60, 90, 119].map((d) => inactivityStage(t0, new Date(Date.parse(t0) + d * 86_400_000)))).toEqual([0, 1, 2, 3, 3]);
  });
  it("available 30 days after the later of delivery and reconciliation", () => {
    expect(rewardAvailableAt("2027-02-01T00:00:00Z", "2027-02-10T00:00:00Z")?.toISOString()).toBe("2027-03-12T00:00:00.000Z");
    expect(rewardAvailableAt(null, "2027-02-10T00:00:00Z")).toBeNull();
  });
  it("$25 minimum, waived only for the whole final balance after participation ended", () => {
    expect(withdrawalCheck({ amountCents: 2500, availableCents: 3000, pendingCents: 0, terminated: false })).toBe("ok");
    expect(withdrawalCheck({ amountCents: 2499, availableCents: 3000, pendingCents: 0, terminated: false })).toBe("below_minimum");
    expect(withdrawalCheck({ amountCents: 3001, availableCents: 3000, pendingCents: 0, terminated: false })).toBe("insufficient");
    expect(withdrawalCheck({ amountCents: 100, availableCents: 100, pendingCents: 0, terminated: true })).toBe("final_payout");
    expect(withdrawalCheck({ amountCents: 60, availableCents: 100, pendingCents: 0, terminated: true })).toBe("below_minimum");
    expect(withdrawalCheck({ amountCents: 100, availableCents: 100, pendingCents: 50, terminated: true })).toBe("below_minimum");
  });
});
