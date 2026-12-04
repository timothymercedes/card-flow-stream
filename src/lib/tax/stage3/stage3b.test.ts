import { describe, expect, it } from "vitest";
import { percentToPpm, quoteDestinationTax, type StripeTaxApi, type StripeTaxCalculation } from "./stripeTaxRates";
import { validateTaxIdentity, type TaxIdentityInput } from "./sellerTaxIdentity";

const NY = { country: "US", state: "NY", postalCode: "10001" };
const bd = (level: string, name: string, pct: string, taxable: number, amount: number) =>
  ({ amount, taxable_amount: taxable, jurisdiction: { level, display_name: name }, tax_rate_details: { percentage_decimal: pct } });
function api(answer: Partial<StripeTaxCalculation>, seen: any[] = []): StripeTaxApi {
  return { calculations: { create: async (p) => { seen.push(p); return { id: "taxcalc_1", livemode: false, currency: "usd", tax_amount_exclusive: 0, ...answer } as StripeTaxCalculation; } } };
}
const nyAnswer: Partial<StripeTaxCalculation> = {
  tax_amount_exclusive: 180,
  line_items: { data: [{ amount: 1999, amount_tax: 177, tax_breakdown: [bd("state", "New York", "4.0", 1999, 80), bd("city", "New York City", "4.5", 1999, 90), bd("district", "MCTD", "0.375", 1999, 7)] }] },
  shipping_cost: { amount: 80, amount_tax: 3, tax_breakdown: [bd("state", "New York", "4.0", 80, 3)] },
};

describe("percentToPpm", () => {
  it("converts provider percentages exactly", () => {
    expect(percentToPpm("8.875")).toBe(88750);
    expect(percentToPpm("4.0")).toBe(40000);
    expect(percentToPpm("0.375")).toBe(3750);
    expect(percentToPpm("0")).toBe(0);
    expect(percentToPpm("6.125000")).toBe(61250);
  });
  it("refuses unreadable or absurd rates", () => {
    for (const bad of ["", "abc", "-1", "1e2", "8,875", null, undefined, "30"]) expect(() => percentToPpm(bad as any)).toThrow();
  });
});

describe("quoteDestinationTax", () => {
  it("asks for tax at the ship-to address and returns lines that add up", async () => {
    const seen: any[] = [];
    const q = await quoteDestinationTax(api(nyAnswer, seen), { environment: "sandbox", orderRef: "order_1", destination: NY, merchandiseCents: 1999, shippingCents: 80 });
    expect(seen[0].customer_details).toEqual({ address: { country: "US", state: "NY", postal_code: "10001" }, address_source: "shipping" });
    expect(seen[0].shipping_cost).toEqual({ amount: 80, tax_behavior: "exclusive" });
    expect(q.totalTaxCents).toBe(180);
    expect(q.lines).toHaveLength(4);
    expect(q.lines.reduce((s, l) => s + l.tax_cents, 0)).toBe(180);
    expect(q.lines[2]).toEqual({ applies_to: "merchandise", jurisdiction_level: "district", jurisdiction_name: "MCTD", rate_ppm: 3750, taxable_cents: 1999, tax_cents: 7 });
    expect(q.lines[3]?.applies_to).toBe("shipping");
  });
  it("sends no shipping line when shipping is free", async () => {
    const seen: any[] = [];
    await quoteDestinationTax(api({ tax_amount_exclusive: 0, line_items: { data: [] } }, seen), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 500, shippingCents: 0 });
    expect("shipping_cost" in seen[0]).toBe(false);
  });
  it("reports why nothing was charged instead of inventing a rate", async () => {
    const q = await quoteDestinationTax(api({ tax_amount_exclusive: 0, line_items: { data: [{ amount: 500, amount_tax: 0, tax_breakdown: [{ amount: 0, taxability_reason: "not_collecting", jurisdiction: { level: "state", display_name: "Oregon" } }] }] } }),
      { environment: "sandbox", orderRef: "o", destination: { country: "US", state: "OR", postalCode: "97201" }, merchandiseCents: 500, shippingCents: 0 });
    expect(q).toMatchObject({ totalTaxCents: 0, lines: [], zeroTaxReasons: ["not_collecting"] });
  });
  it("refuses an answer whose lines do not add up to the total", async () => {
    await expect(quoteDestinationTax(api({ ...nyAnswer, tax_amount_exclusive: 181 }), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 1999, shippingCents: 80 })).rejects.toThrow("do not add up");
  });
  it("refuses a real-money answer in the test environment and the reverse", async () => {
    await expect(quoteDestinationTax(api({ ...nyAnswer, livemode: true }), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 1999, shippingCents: 80 })).rejects.toThrow("environment");
    await expect(quoteDestinationTax(api(nyAnswer), { environment: "live", orderRef: "o", destination: NY, merchandiseCents: 1999, shippingCents: 80 })).rejects.toThrow("environment");
  });
  it("refuses non-US destinations, empty orders and unknown jurisdiction levels", async () => {
    await expect(quoteDestinationTax(api(nyAnswer), { environment: "sandbox", orderRef: "o", destination: { country: "CA", state: "ON", postalCode: "M5V" }, merchandiseCents: 100, shippingCents: 0 })).rejects.toThrow("United States");
    await expect(quoteDestinationTax(api(nyAnswer), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 0, shippingCents: 80 })).rejects.toThrow("Nothing to tax");
    await expect(quoteDestinationTax(api({ tax_amount_exclusive: 5, line_items: { data: [{ amount: 100, amount_tax: 5, tax_breakdown: [bd("galaxy", "X", "5.0", 100, 5)] }] } }), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 100, shippingCents: 0 })).rejects.toThrow("level");
  });
  it("passes a product tax code only when one is given", async () => {
    const seen: any[] = [];
    await quoteDestinationTax(api(nyAnswer, seen), { environment: "sandbox", orderRef: "o", destination: NY, merchandiseCents: 1999, shippingCents: 80, taxCode: "txcd_99999999" });
    expect(seen[0].line_items[0].tax_code).toBe("txcd_99999999");
  });
});

const good: TaxIdentityInput = { legalName: "  Jane   Q Seller ", taxClassification: "individual", tinType: "ssn", tin: "219-09-9999", addressState: "ny", addressPostalCode: "10001", certified: true };
describe("validateTaxIdentity", () => {
  it("keeps only the last four digits in the stored record", () => {
    const r = validateTaxIdentity(good);
    expect(r).toMatchObject({ ok: true, tinForProvider: "219099999", record: { legalName: "Jane Q Seller", tinLast4: "9999", addressState: "NY", businessName: null } });
    if (r.ok) expect(JSON.stringify(r.record)).not.toContain("219099999");
  });
  it("requires the certification", () => {
    expect(validateTaxIdentity({ ...good, certified: false })).toMatchObject({ ok: false });
  });
  it("refuses impossible numbers", () => {
    for (const tin of ["12345678", "1234567890", "000-12-3456", "666-12-3456", "912-12-3456", "219-00-9999", "219-09-0000", "111111111", "123456789", "abcdefghi"]) {
      expect(validateTaxIdentity({ ...good, tin }).ok, tin).toBe(false);
    }
    expect(validateTaxIdentity({ ...good, tinType: "itin", tin: "219-09-9999" }).ok).toBe(false);
    expect(validateTaxIdentity({ ...good, tinType: "itin", tin: "912-70-1234" }).ok).toBe(true);
  });
  it("requires an EIN for corporations, partnerships and trusts", () => {
    expect(validateTaxIdentity({ ...good, taxClassification: "c_corporation" }).ok).toBe(false);
    expect(validateTaxIdentity({ ...good, taxClassification: "c_corporation", tinType: "ein", tin: "12-3456780" }).ok).toBe(true);
    expect(validateTaxIdentity({ ...good, taxClassification: "sole_proprietor" }).ok).toBe(true);
  });
  it("refuses a bad name, state or ZIP and never echoes the number in errors", () => {
    const r = validateTaxIdentity({ ...good, legalName: "J", addressState: "New York", addressPostalCode: "1000" });
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.errors).toHaveLength(3); expect(r.errors.join(" ")).not.toMatch(/\d{4,}/); }
  });
});
