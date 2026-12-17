import { describe, expect, it } from "vitest";
import { buildTaxCenter, taxCenterCsv, type TaxSale } from "./taxCenter";

const sale = (o: Partial<TaxSale>): TaxSale => ({ division: "marketplace", test: false, saleCents: 1475, taxCents: 131, refundedTaxCents: 0, state: "NY", jurisdiction: "US-NY (New York, New York (New York))", provider: "stripe_tax", ...o });

describe("Owner Tax Center", () => {
  it("adds up tax collected, refunded and still held per division, state and jurisdiction", () => {
    const c = buildTaxCenter([sale({}), sale({ refundedTaxCents: 131 }), sale({ division: "live", taxCents: 129, jurisdiction: "US-NY (New York, Erie)" })]);
    expect(c.real).toMatchObject({ sales: 3, collectedCents: 391, refundedCents: 131, heldCents: 260 });
    expect(c.rows.find((r) => r.division === "marketplace")).toMatchObject({ sales: 2, collectedCents: 262, refundedCents: 131, heldCents: 131, source: "Stripe Tax" });
    expect(c.states).toEqual([expect.objectContaining({ state: "NY", heldCents: 260 })]);
  });
  it("keeps taxed and untaxed sales apart and counts real sales that carried no tax", () => {
    const c = buildTaxCenter([sale({}), sale({ taxCents: 0, jurisdiction: null, provider: null, state: "OR" })]);
    expect(c.real).toMatchObject({ taxedSalesCents: 1475, untaxedSalesCents: 1475 });
    expect(c.untaxedRealSales).toBe(1);
    expect(c.rows.find((r) => r.state === "OR")).toMatchObject({ jurisdiction: "No tax charged", source: "No tax recorded" });
  });
  it("never counts test-mode tax as real liability", () => {
    const c = buildTaxCenter([sale({ test: true, division: "pb_bazaar", refundedTaxCents: null })]);
    expect(c.real.heldCents).toBe(0);
    expect(c.test.heldCents).toBe(131);
    expect(c.refundsNotRecorded).toBe(true);
  });
  it("a refund can never return more tax than was collected", () => {
    expect(buildTaxCenter([sale({ refundedTaxCents: 999 })]).real).toMatchObject({ refundedCents: 131, heldCents: 0 });
  });
  it("the download is formula-safe and has one line per row", () => {
    const csv = taxCenterCsv(buildTaxCenter([sale({ jurisdiction: "=HYPERLINK(1)" })]).rows, 2026);
    expect(csv.split("\n").filter(Boolean)).toHaveLength(2);
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("1.31");
  });
});
