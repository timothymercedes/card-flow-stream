import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SELLER_TIERS, SELLER_TIERS_ACTIVE, easternMonthStart, eligibleOrderCents, estimateSellerEarnings, sellingFeeCents, tierForSales, tierProgress } from "./sellerTiers";

const usd = (n: number) => n * 100;

describe("universal monthly selling fee tiers (Owner, Dec 17 2026)", () => {
  it("has exactly the six tiers the Owner wrote", () => {
    expect(SELLER_TIERS.map((t) => [t.name, t.minCents / 100, t.rateBps / 100])).toEqual([
      ["Standard", 0, 8], ["Bronze", 10_000, 7], ["Silver", 20_000, 6], ["Gold", 35_000, 5], ["Platinum", 50_000, 4], ["Diamond", 75_000, 3],
    ]);
  });
  it("gives each tier from its threshold and not one cent earlier", () => {
    expect(tierForSales(0).name).toBe("Standard");
    expect(tierForSales(usd(10_000) - 1).name).toBe("Standard");
    expect(tierForSales(usd(10_000)).name).toBe("Bronze");
    expect(tierForSales(usd(20_000)).name).toBe("Silver");
    expect(tierForSales(usd(35_000) - 1).name).toBe("Silver");
    expect(tierForSales(usd(35_000)).name).toBe("Gold");
    expect(tierForSales(usd(50_000)).name).toBe("Platinum");
    expect(tierForSales(usd(75_000)).name).toBe("Diamond");
    expect(tierForSales(usd(900_000)).name).toBe("Diamond");
  });
  it("says how much more is needed for the next tier", () => {
    expect(tierProgress(usd(4_000))).toMatchObject({ neededCents: usd(6_000), percent: 40 });
    expect(tierProgress(usd(4_000)).next?.name).toBe("Bronze");
    expect(tierProgress(usd(80_000))).toMatchObject({ next: null, neededCents: 0, percent: 100 });
  });
  it("charges the tier rate on merchandise in whole cents", () => {
    expect(sellingFeeCents(12_345, 700)).toBe(864);
    expect(sellingFeeCents(usd(100), 800)).toBe(usd(8));
    expect(sellingFeeCents(usd(100), 300)).toBe(usd(3));
  });
  it("leaves out shipping, refunds, cancellations, disputes, company retail, giveaways and anything not delivered", () => {
    const base = { amount: 105, shippingAmount: 5, status: "delivered", paymentStatus: "paid", deliveredAt: "2026-11-10T15:00:00Z", channel: "marketplace" };
    expect(eligibleOrderCents(base)).toBe(usd(100));
    expect(eligibleOrderCents({ ...base, channel: null })).toBe(usd(100)); // Live sale without a listing
    expect(eligibleOrderCents({ ...base, refundedAmount: 20 })).toBe(usd(80));
    for (const out of [{ refundedAt: "2026-11-20T00:00:00Z" }, { status: "cancelled" }, { status: "refunded" }, { paymentStatus: "pending" }, { deliveredAt: null }, { channel: "bazaar" }, { companyRetail: true }, { isGiveaway: true }, { openDispute: true }])
      expect(eligibleOrderCents({ ...base, ...out })).toBe(0);
  });
  it("uses Eastern Time calendar months, winter and summer", () => {
    expect(easternMonthStart(new Date("2027-01-01T04:59:59Z")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(easternMonthStart(new Date("2027-01-01T05:00:00Z")).toISOString()).toBe("2027-01-01T05:00:00.000Z");
    expect(easternMonthStart(new Date("2027-07-15T12:00:00Z")).toISOString()).toBe("2027-07-01T04:00:00.000Z");
    expect(easternMonthStart(new Date("2026-12-17T16:00:00Z"), -1).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(easternMonthStart(new Date("2026-12-17T16:00:00Z"), 1).toISOString()).toBe("2027-01-01T05:00:00.000Z");
  });
  it("calculator: the illustrative example is 8% plus 2.9% and $0.30 per sale", () => {
    const r = estimateSellerEarnings({ monthlySalesCents: usd(10_000), transactions: 100, rateBps: 700 });
    expect(r.pullbidFeeCents).toBe(usd(700));
    expect(r.traditionalFeeCents).toBe(usd(800) + usd(290) + usd(30));
    expect(r.monthlySavingsCents).toBe(usd(420));
    expect(r.annualSavingsCents).toBe(usd(5_040));
    expect(r.pullbidEarningsCents).toBe(usd(9_300));
    const withProcessing = estimateSellerEarnings({ monthlySalesCents: usd(10_000), transactions: 100, rateBps: 700, includeSellerProcessing: true });
    expect(withProcessing.monthlySavingsCents).toBe(usd(100));
    expect(estimateSellerEarnings({ monthlySalesCents: usd(1_000), transactions: 10, rateBps: 800, includeSellerProcessing: true }).monthlySavingsCents).toBe(0);
  });
  it("the database package carries the same six tiers", () => {
    const sql = readFileSync("release-candidates/seller-monthly-tiers/apply.sql", "utf8");
    for (const t of SELLER_TIERS) expect(sql).toContain(`'${t.key}',${t.minCents === 0 ? "0::bigint" : t.minCents},${t.rateBps}`);
  });
  it("is prepared, not active: real sales keep the weekly rule until the Owner approves", () => {
    expect(SELLER_TIERS_ACTIVE).toBe(false);
  });
});
