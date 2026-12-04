import { describe, expect, it } from "vitest";
import { computeDestinationTax, resolveTaxDestination } from "./destinationTax";
import { summarize1099K, type SellerPayment } from "./form1099k";

describe("destination-based tax", () => {
  it("uses the ship-to address and refuses an order without one", () => {
    expect(resolveTaxDestination({ country: "us", state: "ny", postalCode: "10001" })).toEqual({ ok: true, destination: { country: "US", state: "NY", postalCode: "10001" } });
    expect(resolveTaxDestination(null)).toEqual({ ok: false, reason: "missing_destination" });
    expect(resolveTaxDestination({ country: "US", state: "NY", postalCode: "" })).toEqual({ ok: false, reason: "missing_destination" });
    expect(resolveTaxDestination({ country: "US", state: "New York", postalCode: "10001" })).toEqual({ ok: false, reason: "missing_destination" });
  });
  it("does not guess tax for destinations outside the United States", () => {
    expect(resolveTaxDestination({ country: "CA", state: "ON", postalCode: "M5V 2T6" })).toEqual({ ok: false, reason: "unsupported_country" });
  });
  it("state + local lines always add up to the charged total", () => {
    const r = computeDestinationTax({ merchandiseCents: 1999, shippingCents: 80, shippingTaxable: true,
      jurisdictions: [{ name: "State", rateBps: 400 }, { name: "County", rateBps: 450 }, { name: "District", rateBps: 38 }] });
    expect(r.taxableCents).toBe(2079);
    expect(r.totalTaxCents).toBe(185); // 2079 × 8.88% = 184.6 → 185
    expect(r.lines.reduce((s, l) => s + l.taxCents, 0)).toBe(r.totalTaxCents);
  });
  it("leaves shipping untaxed where the destination does not tax it", () => {
    const r = computeDestinationTax({ merchandiseCents: 10000, shippingCents: 500, shippingTaxable: false, jurisdictions: [{ name: "State", rateBps: 600 }] });
    expect(r.totalTaxCents).toBe(600);
  });
  it("a destination with no sales tax charges nothing", () => {
    expect(computeDestinationTax({ merchandiseCents: 10000, shippingCents: 500, shippingTaxable: true, jurisdictions: [] }).totalTaxCents).toBe(0);
  });
  it("rejects fractional or negative amounts instead of rounding them silently", () => {
    expect(() => computeDestinationTax({ merchandiseCents: 10.5, shippingCents: 0, shippingTaxable: false, jurisdictions: [] })).toThrow();
    expect(() => computeDestinationTax({ merchandiseCents: -1, shippingCents: 0, shippingTaxable: false, jurisdictions: [] })).toThrow();
  });
});

function pay(sellerId: string, n: number, cents: number, paidAt = "2026-06-15T12:00:00Z", extra: Partial<SellerPayment> = {}): SellerPayment[] {
  return Array.from({ length: n }, () => ({ sellerId, grossCents: cents, paidAt, environment: "live" as const, ...extra }));
}

describe("1099-K totals", () => {
  it("federal rule needs BOTH more than $20,000 and more than 200 payments", () => {
    const rows = summarize1099K([
      ...pay("both", 201, 10_000),        // $20,100 over 201 payments
      ...pay("money-only", 10, 500_000),  // $50,000 over 10 payments
      ...pay("count-only", 300, 1_000),   // $3,000 over 300 payments
      ...pay("exact", 200, 10_000),       // exactly $20,000 / 200: not "more than"
    ], 2026);
    expect(Object.fromEntries(rows.map((r) => [r.sellerId, r.federalReportable]))).toEqual({ both: true, "money-only": false, "count-only": false, exact: false });
  });
  it("gross is not reduced by anything and test payments never count", () => {
    const [row] = summarize1099K([...pay("s", 2, 5_000), ...pay("s", 5, 9_999, "2026-06-15T12:00:00Z", { environment: "sandbox" })], 2026);
    expect(row?.grossCents).toBe(10_000);
    expect(row?.transactionCount).toBe(2);
  });
  it("only payments inside the calendar year count, split by month", () => {
    const [row] = summarize1099K([...pay("s", 1, 100, "2025-12-31T23:59:59Z"), ...pay("s", 1, 200, "2026-01-01T00:00:00Z"), ...pay("s", 1, 300, "2026-12-31T23:59:59Z"), ...pay("s", 1, 400, "2027-01-01T00:00:00Z")], 2026);
    expect(row?.grossCents).toBe(500);
    expect(row?.monthlyGrossCents[0]).toBe(200);
    expect(row?.monthlyGrossCents[11]).toBe(300);
  });
  it("a lower state threshold flags the seller for the state only", () => {
    const [row] = summarize1099K(pay("s", 3, 30_000, "2026-03-01T00:00:00Z", { sellerState: "ma" }), 2026, { stateThresholds: { MA: { grossOverCents: 60_000, transactionsOver: 0 } } });
    expect(row?.federalReportable).toBe(false);
    expect(row?.stateReportable).toBe(true);
  });
});
