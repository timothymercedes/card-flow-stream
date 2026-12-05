import { afterEach, describe, expect, it } from "vitest";
import { DestinationTaxProvider, destinationTaxApplies, getTaxProvider, quoteTax } from "./taxProvider.server";
import type { StripeTaxApi } from "./stage3/stripeTaxRates";

const api = (tax: number, o: { livemode?: boolean; throws?: boolean } = {}): StripeTaxApi => ({
  calculations: {
    create: async (p) => {
      if (o.throws) throw new Error("down");
      const ship = p.shipping_cost?.amount ?? 0;
      return {
        id: "taxcalc_1", livemode: o.livemode ?? false, currency: "usd", tax_amount_exclusive: tax,
        line_items: { data: [{ amount: p.line_items[0]!.amount, amount_tax: tax, reference: p.line_items[0]!.reference, tax_breakdown: tax ? [{ amount: tax, taxable_amount: p.line_items[0]!.amount, jurisdiction: { level: "state", display_name: "New York" }, tax_rate_details: { percentage_decimal: "8.875" } }] : [{ amount: 0, taxability_reason: "not_collecting" }] }] },
        shipping_cost: ship ? { amount: ship, amount_tax: 0, tax_breakdown: [] } : null,
      } as never;
    },
  },
});
const input = { itemCents: 2000, shippingCents: 80, buyerCountry: "US", buyerState: "NY", buyerPostalCode: "10001", orderRef: "order-1" };
afterEach(() => { delete process.env["TAX_STAGE3_RELEASED"]; });

describe("which tax engine checkout uses", () => {
  it("destination tax is closed unless the switch is exactly 'true' and the checkout is a Test Mode one", () => {
    expect(destinationTaxApplies(undefined, { environment: "sandbox" })).toBe(false);
    expect(destinationTaxApplies("TRUE", { environment: "sandbox" })).toBe(false);
    expect(destinationTaxApplies("1", { environment: "sandbox" })).toBe(false);
    expect(destinationTaxApplies("true", { environment: "live" })).toBe(false);
    expect(destinationTaxApplies("true", {})).toBe(false);
    expect(destinationTaxApplies("true", { environment: "sandbox" })).toBe(true);
  });
  it("with the switch closed every checkout keeps today's state-table tax, Test Mode included", async () => {
    expect(getTaxProvider({ environment: "sandbox" }).name).toBe("state_table");
    const q = await quoteTax({ ...input, environment: "sandbox" });
    expect(q.provider).toBe("state_table");
  });
  it("with the switch closed, the ZIP code, environment and order reference that checkout now passes change nothing", async () => {
    const plain = await quoteTax({ itemCents: 2000, shippingCents: 80, buyerCountry: "US", buyerState: "NY" });
    for (const environment of ["sandbox", "live"] as const) {
      expect(await quoteTax({ ...input, environment })).toEqual(plain);
    }
    expect(await quoteTax({ ...input, buyerPostalCode: null, environment: "sandbox" })).toEqual(plain);
  });
  it("with the switch open, real-money and unlabelled checkouts still keep the state table", () => {
    process.env["TAX_STAGE3_RELEASED"] = "true";
    expect(getTaxProvider({ environment: "live" }).name).toBe("state_table");
    expect(getTaxProvider({}).name).toBe("state_table");
    expect(getTaxProvider().name).toBe("state_table");
    expect(getTaxProvider({ environment: "sandbox" }).name).toBe("stripe_tax");
  });
});

describe("destination tax at checkout", () => {
  it("charges exactly the provider's amount", async () => {
    const q = await new DestinationTaxProvider(async () => api(178)).quoteTax(input);
    expect(q).toMatchObject({ taxCents: 178, taxableSubtotalCents: 2080, provider: "stripe_tax", jurisdiction: "US-NY", country: "US", state: "NY" });
  });
  it("records $0 when the provider says no tax is due there", async () => {
    const q = await new DestinationTaxProvider(async () => api(0)).quoteTax(input);
    expect(q).toMatchObject({ taxCents: 0, taxRateBps: 0, jurisdiction: null, provider: "stripe_tax" });
  });
  it("stops checkout instead of guessing: provider down, wrong environment, or no ZIP code", async () => {
    await expect(new DestinationTaxProvider(async () => api(178, { throws: true })).quoteTax(input)).rejects.toThrow("Tax could not be worked out");
    await expect(new DestinationTaxProvider(async () => api(178, { livemode: true })).quoteTax(input)).rejects.toThrow("Tax could not be worked out");
    await expect(new DestinationTaxProvider(async () => api(178)).quoteTax({ ...input, buyerPostalCode: null })).rejects.toThrow("shipping address");
  });
});
