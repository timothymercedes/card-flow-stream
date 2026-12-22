import { describe, it, expect } from "vitest";
import { splitSaleForPromo, promoRemainingCents, usedAfterRefund, promoDisplayStatus, promoDeliveryProgress, promoPhase, promoDaysRemaining, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_CAP_CENTS } from "@/lib/introPromotion";

const start = "2026-12-01T12:00:00Z";
const day = (n: number) => new Date(new Date(start).getTime() + n * 86_400_000);
/** Approved on `start`; the first paid sale was on day 2, so the guaranteed 14 days end on day 16. */
const active = (used = 0, completedSales = 0) => ({ status: "active", activatedAt: start, usedCents: used, firstSaleAt: day(2).toISOString(), minimumEndsAt: day(16).toISOString(), completedSales });
const waiting = { status: "active", activatedAt: start, usedCents: 0 };

describe("intro seller promotion", () => {
  it("charges 5% inside the allowance (the rate for enrollments made from Dec 22 2026)", () => { expect(splitSaleForPromo(active(), 10_000, day(1))).toEqual({ promoCents: 10_000, standardCents: 0, promoCommissionCents: 500 }); });
  it("a sale crossing $3,000 splits: $200 at the promotional rate, $300 back to normal", () => { const r = splitSaleForPromo(active(280_000), 50_000, day(2)); expect(r.promoCents).toBe(20_000); expect(r.standardCents).toBe(30_000); });
  it("after the cap everything is normal commission", () => { expect(splitSaleForPromo(active(300_000), 5_000, day(3)).promoCents).toBe(0); expect(promoDisplayStatus(active(300_000), day(3))).toBe("cap_reached"); });
  it("the Owner's figures: 14 days minimum, 15 completed sales, $3,000 absolute limit (Dec 22 2026)", () => { expect([INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_CAP_CENTS]).toEqual([14, 15, 300_000]); });
  it("the period starts with the first paid sale, not with approval: an approved seller with no sale yet keeps the whole offer", () => {
    expect(promoPhase(waiting, day(60))).toBe("awaiting_first_sale");
    expect(promoDisplayStatus(waiting, day(60))).toBe("awaiting_first_sale");
    expect(promoRemainingCents(waiting, day(60))).toBe(300_000);
    expect(promoDaysRemaining(waiting, day(60))).toBeNull();
  });
  it("sellers get at least 14 days from the first sale, however many sales they complete", () => {
    expect(promoPhase(active(1_000, 40), day(15.9))).toBe("minimum");
    expect(promoRemainingCents(active(1_000, 40), day(15.9))).toBe(299_000);
    expect(promoDaysRemaining(active(), day(2))).toBe(14);
    expect(promoDaysRemaining(active(), day(15.5))).toBe(1);
  });
  it("after 14 days with fewer than 15 eligible paid sales the offer is extended until the 15th, without waiting for delivery", () => {
    expect(promoDisplayStatus(active(1_000, 14), day(40))).toBe("extended");
    expect(promoRemainingCents(active(1_000, 14), day(40))).toBe(299_000);
    expect(promoDaysRemaining(active(1_000, 14), day(40))).toBe(0);
    expect(promoDisplayStatus(active(1_000, 15), day(16))).toBe("expired");
    expect(promoRemainingCents(active(1_000, 15), day(16))).toBe(0);
  });
  it("$3,000 overrides every extension: nothing is left at the limit, inside the 14 days or extended", () => {
    expect(promoRemainingCents(active(300_000, 3), day(5))).toBe(0);
    expect(promoDisplayStatus(active(300_000, 3), day(5))).toBe("cap_reached");
    expect(promoDisplayStatus(active(300_000, 3), day(40))).toBe("cap_reached");
    expect(splitSaleForPromo(active(300_000, 3), 5_000, day(40)).promoCents).toBe(0);
  });
  it("an enrollment approved under the earlier terms keeps them: 14 days from approval, no extension", () => {
    const earlier = { status: "active", activatedAt: start, usedCents: 0, minimumEndsAt: day(14).toISOString(), completedSales: 2 };
    expect(promoRemainingCents(earlier, day(13.9))).toBe(300_000);
    expect(promoDisplayStatus(earlier, day(14))).toBe("expired");
  });
  it("not active before an admin activates it", () => { expect(splitSaleForPromo({ status: "eligible", activatedAt: null, usedCents: 0 }, 5_000, day(1)).promoCents).toBe(0); });
  it("refunds and returns give allowance back, never below zero", () => { expect(usedAfterRefund(100_000, 30_000)).toBe(70_000); expect(usedAfterRefund(10_000, 50_000)).toBe(0); });
  it("revoked enrollments get nothing", () => { expect(promoRemainingCents({ status: "revoked", activatedAt: start, usedCents: 0 }, day(1))).toBe(0); });
  it("counts delivered sales toward the limit while paid sales on the way hold their place (Owner rule, Dec 17 2026)", () => {
    const progress = promoDeliveryProgress([{ promoCents: 120_000, delivered: true }, { promoCents: 100_000, delivered: false }, { promoCents: 80_000, returnedCents: 80_000, delivered: true }]);
    expect(progress).toEqual({ deliveredCents: 120_000, onTheWayCents: 100_000 });
    // Delivered plus on the way is what is already in use, so a new sale gets the promotional rate only on what is left of $3,000.
    const used = progress.deliveredCents + progress.onTheWayCents;
    expect(splitSaleForPromo(active(used), 100_000, day(3)).promoCents).toBe(80_000);
  });
});
