import { describe, expect, it } from "vitest";
import { orderMoney, planCheckoutTax } from "./checkoutTaxPlan";
import { build1099KExport, csvCell } from "./form1099kExport";
import { summarize1099K, type SellerPayment } from "./form1099k";
import type { StripeTaxApi, StripeTaxCalculation } from "./stripeTaxRates";

const NY = { country: "US", state: "NY", postalCode: "10001" };
const api = (calc: Partial<StripeTaxCalculation> | Error): StripeTaxApi => ({ calculations: { create: async () => { if (calc instanceof Error) throw calc; return { id: "taxcalc_1", livemode: false, currency: "usd", tax_amount_exclusive: 0, ...calc } as StripeTaxCalculation; } } });
const taxed = api({
  tax_amount_exclusive: 888,
  line_items: { data: [{ amount: 10000, amount_tax: 888, tax_breakdown: [
    { amount: 400, taxable_amount: 10000, jurisdiction: { level: "state", display_name: "New York" }, tax_rate_details: { percentage_decimal: "4.0" } },
    { amount: 488, taxable_amount: 10000, jurisdiction: { level: "city", display_name: "New York City" }, tax_rate_details: { percentage_decimal: "4.875" } }] }] },
});
const base = { environment: "sandbox" as const, orderRef: "order-1", shipTo: NY, merchandiseCents: 10000, shippingCents: 0 };

describe("planCheckoutTax", () => {
  it("charges exactly the provider's total, explained by its lines", async () => {
    const plan = await planCheckoutTax(taxed, base);
    expect(plan.kind).toBe("charge");
    if (plan.kind !== "charge") return;
    expect(plan.taxCents).toBe(888);
    expect(plan.quote.lines.reduce((n, l) => n + l.tax_cents, 0)).toBe(888);
  });
  it("records $0 with the reason when the provider says no tax is due", async () => {
    const plan = await planCheckoutTax(api({ line_items: { data: [{ amount: 10000, amount_tax: 0, tax_breakdown: [{ amount: 0, taxability_reason: "not_collecting" }] }] } }), base);
    expect(plan).toMatchObject({ kind: "no_tax_due", taxCents: 0, reasons: ["not_collecting"] });
  });
  it("stops checkout without an address, and for a country it cannot tax", async () => {
    expect(await planCheckoutTax(taxed, { ...base, shipTo: null })).toMatchObject({ kind: "stop", reason: "missing_destination" });
    expect(await planCheckoutTax(taxed, { ...base, shipTo: { country: "DE", state: "BE", postalCode: "10115" } })).toMatchObject({ kind: "stop", reason: "unsupported_country" });
  });
  it("stops checkout, never guesses, when the provider fails", async () => {
    expect(await planCheckoutTax(api(new Error("down")), base)).toMatchObject({ kind: "stop", reason: "tax_unavailable" });
  });
  it("stops when a real-money answer arrives for a test order, or the lines do not add up", async () => {
    expect(await planCheckoutTax(api({ livemode: true }), base)).toMatchObject({ kind: "stop", reason: "tax_unavailable" });
    expect(await planCheckoutTax(api({ tax_amount_exclusive: 500, line_items: { data: [] } }), base)).toMatchObject({ kind: "stop", reason: "tax_unavailable" });
  });
});

describe("orderMoney", () => {
  it("puts tax in the buyer's total and never in the seller's earnings base", async () => {
    const plan = await planCheckoutTax(taxed, base);
    if (plan.kind === "stop") throw new Error("unexpected");
    expect(orderMoney({ merchandiseCents: 10000, shippingCents: 0, buyerFeeCents: 123, plan })).toEqual({ buyerTotalCents: 11011, taxHeldForAuthoritiesCents: 888, sellerEarningsBaseCents: 10000 });
  });
  it("refuses a tax answer that was worked out for different amounts", async () => {
    const plan = await planCheckoutTax(taxed, base);
    if (plan.kind === "stop") throw new Error("unexpected");
    expect(() => orderMoney({ merchandiseCents: 12000, shippingCents: 0, buyerFeeCents: 0, plan })).toThrow("different amounts");
  });
});

describe("1099-K export", () => {
  const pay = (sellerId: string, n: number, cents: number, state = "NY"): SellerPayment[] => Array.from({ length: n }, (_, i) => ({ sellerId, grossCents: cents, paidAt: `2026-${String((i % 12) + 1).padStart(2, "0")}-15T12:00:00Z`, sellerState: state, environment: "live" as const }));
  const rows = summarize1099K([...pay("big", 201, 10_000), ...pay("small", 3, 5_000), ...pay("=cmd", 201, 10_000)], 2026);
  it("lists sellers over the line without a tax form, and unverified ones, separately", () => {
    const out = build1099KExport(rows, [{ sellerId: "=cmd", legalName: "Ann Seller", tinType: "ssn", tinLast4: "6789", verified: false }]);
    expect(out.missingIdentity).toEqual(["big"]);
    expect(out.unverifiedIdentity).toEqual(["=cmd"]);
    expect(out.totals).toEqual({ sellers: 3, grossCents: 201 * 10_000 * 2 + 15_000, federalForms: 2, stateForms: 0 });
  });
  it("writes whole-cent amounts and never more of a tax ID than the last four digits", () => {
    const out = build1099KExport(rows, [{ sellerId: "big", legalName: "Big Co", tinType: "ein", tinLast4: "4321", verified: true }]);
    const big = out.csv.split("\r\n").find((l) => l.startsWith('"big"'))!;
    expect(big).toContain('"20100.00"');
    expect(big).toContain('"4321"');
    expect(out.csv).not.toMatch(/\d{9}|\d{3}-\d{2}-\d{4}|\d{2}-\d{7}/);
  });
  it("neutralises spreadsheet formulas and quotes", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(build1099KExport(rows, []).csv).toContain(`"'=cmd"`);
  });
});
