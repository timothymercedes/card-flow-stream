import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTRO_PROMO_RATE, INTRO_PROMO_RATE_REVISED, INTRO_PROMO_RATE_TODAY } from "./introPromotion";
import {
  PROTECTION_MS, SELLER_TIERS, SELLER_TIERS_ACTIVE, TIER_WINDOW_MS, advanceTierState, eligibleOrderCents, estimateSellerEarnings, ratePct, replayTierState, rollingCents,
  sellingFeeCents, startTierState, tierForSales, tierNotices, tierOutlook, tierProgress, type Delivery, type TierEvent,
} from "./sellerTiers";

const usd = (n: number) => n * 100;
const at = (s: string) => Date.parse(`2027-${s}:00Z`);
const sale = (dollars: number, when: string): Delivery => ({ at: at(when), cents: usd(dollars) });
/** The same one-line history the database rehearsal prints, so both can be compared word for word. */
const line = (events: TierEvent[]) => events.map((e) => `${e.kind}@${new Date(e.at).toISOString().slice(5, 16).replace("T", " ")}>${e.toTier}/${e.toRateBps}/${e.protectedUntil == null ? "-" : new Date(e.protectedUntil).toISOString().slice(5, 16).replace("T", " ")}`).join(" ");

describe("universal seller tiers, rolling 30 days with rate protection (Owner, Dec 17 2026)", () => {
  it("has exactly the seven tiers the Owner wrote", () => {
    expect(SELLER_TIERS.map((t) => [t.name, t.minCents / 100, t.rateBps / 100])).toEqual([
      ["Standard", 0, 8], ["Bronze", 15_000, 7], ["Silver", 35_000, 6], ["Gold", 65_000, 5], ["Platinum", 100_000, 4.5], ["Diamond", 150_000, 4], ["Elite", 200_000, 3],
    ]);
    expect(ratePct(450)).toBe("4.5%");
  });
  it("gives each tier from its threshold and not one cent earlier", () => {
    for (const [dollars, name] of [[15_000, "Bronze"], [35_000, "Silver"], [65_000, "Gold"], [100_000, "Platinum"], [150_000, "Diamond"], [200_000, "Elite"]] as const) {
      expect(tierForSales(usd(dollars)).name).toBe(name);
      expect(tierForSales(usd(dollars) - 1).name).not.toBe(name);
    }
    expect(tierForSales(0).name).toBe("Standard");
    expect(tierForSales(usd(9_000_000)).name).toBe("Elite");
  });
  it("says how much more is needed for the next tier", () => {
    expect(tierProgress(usd(6_000))).toMatchObject({ neededCents: usd(9_000), percent: 40 });
    expect(tierProgress(usd(6_000)).next?.name).toBe("Bronze");
    expect(tierProgress(usd(250_000))).toMatchObject({ next: null, neededCents: 0, percent: 100 });
  });
  it("charges the tier rate on merchandise in whole cents", () => {
    expect(sellingFeeCents(12_345, 700)).toBe(864);
    expect(sellingFeeCents(usd(100), 450)).toBe(450);
    expect(sellingFeeCents(usd(100), 300)).toBe(usd(3));
  });
  it("leaves out shipping, refunds, cancellations, disputes, fraud exclusions, company retail, giveaways and anything not delivered", () => {
    const base = { amount: 105, shippingAmount: 5, status: "delivered", paymentStatus: "paid", deliveredAt: "2026-11-10T15:00:00Z", channel: "marketplace" };
    expect(eligibleOrderCents(base)).toBe(usd(100));
    expect(eligibleOrderCents({ ...base, channel: null })).toBe(usd(100)); // Live sale without a listing
    expect(eligibleOrderCents({ ...base, refundedAmount: 20 })).toBe(usd(80));
    for (const out of [{ refundedAt: "2026-11-20T00:00:00Z" }, { status: "cancelled" }, { status: "refunded" }, { paymentStatus: "pending" }, { deliveredAt: null }, { channel: "bazaar" }, { companyRetail: true }, { isGiveaway: true }, { openDispute: true }, { excluded: true }])
      expect(eligibleOrderCents({ ...base, ...out })).toBe(0);
  });
  it("counts one sale from its delivery until exactly 720 hours later", () => {
    const d = [sale(100, "01-10 12:00")];
    expect(TIER_WINDOW_MS).toBe(720 * 3_600_000);
    expect(rollingCents(d, at("01-10 12:00") - 1000)).toBe(0);
    expect(rollingCents(d, at("01-10 12:00"))).toBe(usd(100));
    expect(rollingCents(d, at("02-09 12:00") - 1000)).toBe(usd(100));
    expect(rollingCents(d, at("02-09 12:00"))).toBe(0);
  });
  it("upgrades the moment the threshold is reached, protects the rate, then moves down when protection ends (same history as the database rehearsal)", () => {
    const d = [sale(10_000, "01-02 10:00"), sale(5_000, "01-05 09:00"), sale(50, "02-02 13:00")];
    const start = startTierState(d, at("01-01 00:00"));
    expect(start.state).toMatchObject({ tier: "standard", protectedUntil: null });
    const jan20 = advanceTierState(start.state, d, at("01-20 00:00"));
    expect(jan20.state).toMatchObject({ tier: "bronze", rateBps: 700, earnedAt: at("01-05 09:00"), protectedUntil: at("02-04 09:00") });
    // Feb 3: the first sale has expired and the balance is $5,050, but 7% is protected; the $50 sale did not move the end date.
    const feb3 = advanceTierState(jan20.state, d, at("02-03 00:00"));
    expect(feb3.state).toMatchObject({ tier: "bronze", rollingCents: usd(5_050), protectedUntil: at("02-04 09:00") });
    expect(advanceTierState(feb3.state, d, at("02-04 09:00") - 1000).state.tier).toBe("bronze");
    const feb10 = advanceTierState(feb3.state, d, at("02-10 00:00"));
    expect(feb10.state).toMatchObject({ tier: "standard", rateBps: 800, protectedUntil: null });
    expect(line(replayTierState(d, at("01-01 00:00"), at("02-10 00:00")).events)).toBe("start@01-01 00:00>standard/800/- upgrade@01-05 09:00>bronze/700/02-04 09:00 downgrade@02-04 09:00>standard/800/-");
  });
  it("renews protection for 30 days when the seller still qualifies at the review", () => {
    const d = [sale(18_000, "01-03 00:00"), sale(16_000, "01-25 00:00")];
    expect(line(replayTierState(d, at("01-01 00:00"), at("03-10 00:00")).events)).toBe("start@01-01 00:00>standard/800/- upgrade@01-03 00:00>bronze/700/02-02 00:00 renewal@02-02 00:00>bronze/700/03-04 00:00 downgrade@03-04 00:00>standard/800/-");
  });
  it("a higher tier during protection starts a new 30 days, and the review moves the seller to the tier the balance earns", () => {
    const d = [sale(15_000, "01-03 00:00"), sale(20_000, "01-20 00:00"), sale(16_000, "02-10 00:00")];
    const feb5 = replayTierState(d, at("01-01 00:00"), at("02-05 00:00")).state;
    expect(feb5).toMatchObject({ tier: "silver", rateBps: 600, protectedUntil: at("02-19 00:00"), rollingCents: usd(20_000) });
    expect(PROTECTION_MS).toBe(TIER_WINDOW_MS);
    expect(line(replayTierState(d, at("01-01 00:00"), at("02-25 00:00")).events)).toBe("start@01-01 00:00>standard/800/- upgrade@01-03 00:00>bronze/700/02-02 00:00 upgrade@01-20 00:00>silver/600/02-19 00:00 downgrade@02-19 00:00>bronze/700/03-21 00:00");
  });
  it("gives the same history whether the tier is checked every six hours or once", () => {
    const d = [sale(9_000, "01-03 07:10"), sale(7_000, "01-09 22:40"), sale(16_000, "02-01 03:05"), sale(21_000, "02-12 15:30"), sale(400, "03-02 01:00")];
    const once = replayTierState(d, at("01-01 00:00"), at("04-20 00:00"));
    let s = startTierState(d, at("01-01 00:00")).state; const seen: TierEvent[] = [];
    for (let t = at("01-01 06:00"); t <= at("04-20 00:00"); t += 6 * 3_600_000) { const step = advanceTierState(s, d, t); s = step.state; seen.push(...step.events); }
    expect(line(seen)).toBe(line(once.events.slice(1)));
    expect(line(once.events)).toMatch(/upgrade.*renewal.*upgrade.*downgrade/);
    expect(s).toEqual(once.state);
  });
  it("tells a seller what the next review will see and what is needed to keep or raise the tier", () => {
    const d = [sale(15_000, "01-03 00:00"), sale(20_000, "01-20 00:00")], now = at("02-01 00:00");
    const state = replayTierState(d, at("01-01 00:00"), now).state, o = tierOutlook(state, d, now);
    expect(o).toMatchObject({ rollingCents: usd(35_000), neededForNextCents: usd(30_000), reviewAt: at("02-19 00:00"), balanceAtReviewCents: 0, projectedTier: "standard", neededToKeepCents: usd(35_000) });
    expect(o.next?.name).toBe("Gold");
    expect(o.expiring).toEqual({ in7Cents: usd(15_000), in14Cents: usd(15_000), in30Cents: usd(35_000) });
    // Gold (5%) instead of Silver (6%) on the same $35,000 would save $350.
    expect(o.nextTierSavingsCents).toBe(usd(350));
    expect(tierNotices(state, o, now)).toEqual([]);
    const later = at("02-13 00:00"), o2 = tierOutlook(advanceTierState(state, d, later).state, d, later);
    expect(tierNotices(state, o2, later)).toEqual([{ kind: "at_risk", tier: "silver", neededCents: usd(35_000), reviewAt: at("02-19 00:00") }]);
    const near = [sale(14_000, "01-03 00:00")], s2 = replayTierState(near, at("01-01 00:00"), at("01-04 00:00")).state;
    expect(tierNotices(s2, tierOutlook(s2, near, at("01-04 00:00")), at("01-04 00:00"))).toEqual([{ kind: "near_upgrade", tier: "bronze", neededCents: usd(1_000) }]);
  });
  it("calculator: the illustrative example is 8% plus 2.9% and $0.30 per sale", () => {
    const r = estimateSellerEarnings({ salesCents: usd(20_000), transactions: 100, rateBps: 700 });
    expect(r.pullbidFeeCents).toBe(usd(1_400));
    expect(r.traditionalFeeCents).toBe(usd(1_600) + usd(580) + usd(30));
    expect(r.periodSavingsCents).toBe(usd(810));
    expect(r.annualSavingsCents).toBe(usd(9_720));
    expect(estimateSellerEarnings({ salesCents: usd(20_000), transactions: 100, rateBps: 700, includeSellerProcessing: true }).periodSavingsCents).toBe(usd(200));
    expect(estimateSellerEarnings({ salesCents: usd(1_000), transactions: 10, rateBps: 800, includeSellerProcessing: true }).periodSavingsCents).toBe(0);
  });
  it("the database package carries the same seven tiers, the same 720 hours and the 5% promotion default", () => {
    const sql = readFileSync("release-candidates/seller-rolling-tiers/apply.sql", "utf8");
    SELLER_TIERS.forEach((t, rank) => expect(sql).toContain(`('${t.key}',${t.minCents === 0 ? "0::bigint" : t.minCents},${t.rateBps},${rank})`));
    expect(sql).toContain("interval '720 hours'");
    expect(sql).not.toMatch(/interval '30 days'|date_trunc\('month'/);
    expect(sql).toContain("ALTER COLUMN rate_bps SET DEFAULT 500");
    expect(readFileSync("release-candidates/seller-rolling-tiers/rehearsal-output.txt", "utf8")).toMatch(/ALL PASS: 35 checks/);
  });
  it("the package running live is the rehearsed one, byte for byte (migration 0281)", () => {
    expect(readFileSync("drizzle/migrations/0281_seller_rolling_tiers.sql", "utf8")).toBe(readFileSync("release-candidates/seller-rolling-tiers/apply.sql", "utf8"));
  });
  it("is active (Owner, Dec 22 2026): real sales are priced by the tiers and new enrollments get 5%", () => {
    expect(SELLER_TIERS_ACTIVE).toBe(true);
    expect(INTRO_PROMO_RATE).toBe(0.05);
    expect([INTRO_PROMO_RATE_TODAY, INTRO_PROMO_RATE_REVISED]).toEqual([0.03, 0.05]);
    expect(INTRO_PROMO_RATE).toBe(SELLER_TIERS_ACTIVE ? 0.05 : 0.03);
  });
});
