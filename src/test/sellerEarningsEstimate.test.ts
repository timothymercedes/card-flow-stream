import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CARD_PROCESSING, sellerEarningsEstimate, sellingFeeToday } from "@/lib/sellerEarningsEstimate";
import { tierForSales } from "@/lib/sellerTiers";
import { mediaIdentityAudience } from "@/lib/personalProfileAudience";
import { profilePhotos } from "@/lib/personalPhotoPrivacy";

const usd = (n: number) => Math.round(n * 100);

describe("Seller Earnings Calculator", () => {
  it("the Owner's example: $10 in sales with a $50 average is one $10 transaction, never zero transactions with fees", () => {
    const r = sellerEarningsEstimate({ salesCents: usd(10), averageCents: usd(50), channel: "live" });
    expect(r.transactions).toBe(1);
    expect(r.averageCents).toBe(usd(10));
    expect(r.averageAdjusted).toBe(true);
    expect(r.sellerProcessingMaxCents).toBe(29 + 30);
  });
  it("no sales means no transactions, no fees and no savings", () => {
    const r = sellerEarningsEstimate({ salesCents: 0, averageCents: usd(50), channel: "live" });
    expect([r.transactions, r.sellingFeeCents, r.sellerProcessingMaxCents, r.traditionalFeeCents, r.monthlySavingsCents, r.proceedsCents]).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it("the number of transactions always follows from sales and the average sale", () => {
    expect(sellerEarningsEstimate({ salesCents: usd(20_000), averageCents: usd(50), channel: "marketplace" }).transactions).toBe(400);
    expect(sellerEarningsEstimate({ salesCents: usd(20_000), averageCents: 0, channel: "marketplace" }).transactions).toBe(1);
  });
  it("today's selling fee is the weekly rule: 5% on the first $500 of each week, 8% above", () => {
    // 30 days of $500 a week is $2,142.86 at 5%.
    expect(sellingFeeToday(usd(1_000), tierForSales(usd(1_000)), false)).toBe(usd(50));
    expect(sellingFeeToday(usd(20_000), tierForSales(usd(20_000)), false)).toBe(Math.round(214_286 * 0.05 + (2_000_000 - 214_286) * 0.08));
  });
  it("once the tiers are switched on the selling fee is the tier rate", () => {
    const r = sellerEarningsEstimate({ salesCents: usd(20_000), averageCents: usd(50), channel: "marketplace", tiersActive: true });
    expect(r.tier.key).toBe("bronze");
    expect(r.sellingFeeCents).toBe(usd(1_400));
  });
  it("Marketplace: buyers pay card processing, so the seller pays none", () => {
    const r = sellerEarningsEstimate({ salesCents: usd(20_000), averageCents: usd(50), channel: "marketplace" });
    expect(r.sellerProcessingMaxCents).toBe(0);
    expect(r.proceedsCents).toBe(r.proceedsLowestCents);
    expect(r.proceedsCents).toBe(usd(20_000) - r.sellingFeeCents);
  });
  it("Live Auctions: shows both ends, from buyers paying processing to the seller paying it on every payment", () => {
    const r = sellerEarningsEstimate({ salesCents: usd(20_000), averageCents: usd(50), channel: "live" });
    expect(r.sellerProcessingMaxCents).toBe(usd(580) + 400 * 30);
    expect(r.proceedsLowestCents).toBe(r.proceedsCents - r.sellerProcessingMaxCents);
    expect(r.monthlySavingsLowestCents).toBe(r.monthlySavingsCents - r.sellerProcessingMaxCents);
    expect(r.annualSavingsCents).toBe(r.monthlySavingsCents * 12);
  });
  it("savings are never negative and never exceed the illustrative example's fees", () => {
    for (const sales of [1, 10, 499, 5_000, 250_000]) for (const channel of ["marketplace", "live"] as const) {
      const r = sellerEarningsEstimate({ salesCents: usd(sales), averageCents: usd(25), channel });
      expect(r.monthlySavingsLowestCents).toBeGreaterThanOrEqual(0);
      expect(r.monthlySavingsCents).toBeLessThanOrEqual(r.traditionalFeeCents);
    }
  });
  it("uses the same card processing figures as the payment code", () => {
    const source = readFileSync("src/lib/stripe.server.ts", "utf8");
    expect(source).toContain(`STRIPE_PROCESSING_RATE = ${CARD_PROCESSING.bps / 10_000}`);
    expect(source).toContain(`STRIPE_PROCESSING_FIXED_CENTS = ${CARD_PROCESSING.fixedCents}`);
  });
});

describe("profile pictures of members who have not saved a social profile", () => {
  it("are checked against the same public audience their profile page is shown with", () => {
    expect(mediaIdentityAudience(null, false)).toBe("public");
    expect(mediaIdentityAudience({ audience: "followers" }, false)).toBe("followers");
  });
  it("stay closed when the profile read fails", () => {
    expect(mediaIdentityAudience(null, true)).toBeNull();
    expect(mediaIdentityAudience({ audience: "public" }, true)).toBeNull();
  });
  it("Photos lists the profile picture and cover photos once each, beside post photos", () => {
    const m = (id: string, slot: string, post_id: string | null = null, kind = "image") => ({ id, slot, kind, post_id });
    const out = profilePhotos([m("a", "avatar"), m("c0", "cover0"), m("c0", "cover0"), m("p", "post", "post1"), m("v", "post", "post1", "video"), m("x", "wallpaper")], [{ id: "post1" }]);
    expect(out.map((x) => x.id)).toEqual(["a", "c0", "p"]);
  });
});
