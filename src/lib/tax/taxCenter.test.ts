import { describe, expect, it } from "vitest";
import { buildTaxCenter, refundedTaxShare, taxCenterCsv, taxPaymentProblem, taxPayments, type TaxSale } from "./taxCenter";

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
  it("a fully refunded PB Bazaar order returns all of its tax, a partial refund the same share", () => {
    // BZ-2BA0E2FBD0: $20.29 paid with $1.63 tax, refunded in full.
    expect(refundedTaxShare(163, 2029, 2029)).toBe(163);
    expect(refundedTaxShare(163, 2029, 0)).toBe(0);
    expect(refundedTaxShare(200, 2000, 500)).toBe(50);
    expect(refundedTaxShare(163, 2029, 9999)).toBe(163);
    const c = buildTaxCenter([sale({ division: "pb_bazaar", taxCents: 163, refundedTaxCents: refundedTaxShare(163, 2029, 2029) })]);
    expect(c.real).toMatchObject({ collectedCents: 163, refundedCents: 163, heldCents: 0 });
    expect(c.refundsNotRecorded).toBe(false);
  });
  it("what is still to pay is tax held minus the payments recorded for that state", () => {
    const p = taxPayments([{ state: "NY", heldCents: 500 }, { state: "Not recorded", heldCents: 40 }], [{ code: "NY", name: "New York", remittedCents: 200 }, { code: "CA", name: "California", remittedCents: 0 }]);
    expect(p.lines).toEqual([{ code: "NY", name: "New York", heldCents: 500, remittedCents: 200, stillOwedCents: 300 }]);
    expect(p).toMatchObject({ heldCents: 540, remittedCents: 200, noStateCents: 40, stillOwedCents: 340 });
  });
  it("a payment can never be more than the tax still held for the state", () => {
    expect(taxPaymentProblem(300, 300)).toBeNull();
    expect(taxPaymentProblem(301, 300)).toContain("Only $3.00 is still held");
    expect(taxPaymentProblem(0, 300)).toContain("above zero");
    expect(taxPaymentProblem(100, 0)).toContain("nothing to record");
  });
});
