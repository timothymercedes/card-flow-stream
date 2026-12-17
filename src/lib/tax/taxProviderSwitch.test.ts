import { describe, expect, it } from "vitest";
import { DestinationTaxProvider, getTaxProvider, quoteTax } from "./taxProvider.server";
import { taxAddress, taxAddressStamp } from "./taxAddress";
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

describe("which tax engine checkout uses", () => {
  it("every payment, test or real, uses the tax service; there is no rate table to fall back to", () => {
    expect(getTaxProvider({ environment: "sandbox" }).name).toBe("stripe_tax");
    expect(getTaxProvider({ environment: "live" }).name).toBe("stripe_tax");
    expect(getTaxProvider().name).toBe("stripe_tax");
  });
  it("an order shipped outside the United States carries no US sales tax and asks no provider", async () => {
    expect(await quoteTax({ itemCents: 1999, shippingCents: 500, buyerCountry: "CA", buyerState: "ON" })).toMatchObject({ taxCents: 0, provider: "none", jurisdiction: null });
  });
});

describe("the address tax is worked out for", () => {
  const saved = { address_line1: "1 Home St", address_city: "Albany", address_state: "ny", address_zip: "12207", address_country: "us" };
  it("is the order's own delivery address when it has one", () => {
    expect(taxAddress({ ship_address: "350 5th Ave", ship_city: "New York", ship_state: "NY", ship_zip: "10118", ship_country: "US" }, saved))
      .toEqual({ buyerCountry: "US", buyerState: "NY", buyerPostalCode: "10118", buyerLine1: "350 5th Ave", buyerCity: "New York" });
  });
  it("is the saved delivery address while the order has no complete ship-to", () => {
    expect(taxAddress({ ship_zip: "", ship_state: "" }, saved)).toEqual({ buyerCountry: "US", buyerState: "NY", buyerPostalCode: "12207", buyerLine1: "1 Home St", buyerCity: "Albany" });
    expect(taxAddress(null, null)).toEqual({ buyerCountry: "US", buyerState: null, buyerPostalCode: null, buyerLine1: null, buyerCity: null });
  });
  it("reads an address saved with the state's full name", () => {
    expect(taxAddress({ ship_state: "New york", ship_zip: "14201", ship_country: "USA" }, null)).toMatchObject({ buyerCountry: "US", buyerState: "NY" });
    expect(taxAddress(null, { address_state: "District of Columbia", address_zip: "20001" }).buyerState).toBe("DC");
    expect(taxAddress(null, { address_state: "Atlantis", address_zip: "20001" }).buyerState).toBe("ATLANTIS");
  });
  it("an order shipped abroad is never taxed at the buyer's saved US address", () => {
    expect(taxAddress({ ship_country: "GB", ship_state: "", ship_zip: "" }, saved)).toMatchObject({ buyerCountry: "GB", buyerState: null });
    expect(taxAddress({ ship_country: "US", ship_state: "", ship_zip: "" }, saved)).toMatchObject({ buyerCountry: "US", buyerState: "NY", buyerPostalCode: "12207" });
  });
  it("any change to the address asks for the tax again", () => {
    expect(taxAddressStamp(saved)).not.toBe(taxAddressStamp({ ...saved, address_line1: "2 Home St" }));
    expect(taxAddressStamp(saved)).not.toBe(taxAddressStamp({ ...saved, address_city: "Troy" }));
    expect(taxAddressStamp(saved)).not.toBe(taxAddressStamp({ ...saved, address_zip: "12180" }));
  });
  it("sends the street and city to the tax service so county, city and district tax is exact", async () => {
    let sent: unknown;
    const spy: StripeTaxApi = { calculations: { create: async (p) => { sent = p.customer_details.address; return api(131).calculations.create(p); } } };
    await new DestinationTaxProvider(async () => spy).quoteTax({ ...input, buyerLine1: "350 5th Ave", buyerCity: "New York" });
    expect(sent).toEqual({ country: "US", state: "NY", postal_code: "10001", line1: "350 5th Ave", city: "New York" });
  });
});

describe("destination tax at checkout", () => {
  it("charges exactly the provider's amount", async () => {
    const q = await new DestinationTaxProvider(async () => api(178)).quoteTax(input);
    expect(q).toMatchObject({ taxCents: 178, taxableSubtotalCents: 2080, provider: "stripe_tax", jurisdiction: "US-NY (New York)", country: "US", state: "NY" });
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

describe("tax on a real payment", () => {
  const live = (tax: number, reason?: string): StripeTaxApi => ({ calculations: { create: async (p) => ({
    id: "taxcalc_live", livemode: true, currency: "usd", tax_amount_exclusive: tax,
    line_items: { data: [{ amount: p.line_items[0]!.amount, amount_tax: tax, reference: p.line_items[0]!.reference, tax_breakdown: tax ? [{ amount: tax, taxable_amount: p.line_items[0]!.amount, jurisdiction: { level: "state", display_name: "New York" }, tax_rate_details: { percentage_decimal: "8.875" } }] : reason ? [{ amount: 0, taxability_reason: reason }] : [] }] },
    shipping_cost: null,
  }) as never } });
  const strict = (a: StripeTaxApi) => new DestinationTaxProvider(async () => a, { environment: "live", strict: true });
  it("charges the provider's exact amount", async () => {
    expect(await strict(live(178)).quoteTax(input)).toMatchObject({ taxCents: 178, provider: "stripe_tax" });
  });
  it("stops instead of assuming tax-exempt when no registration exists or $0 is unexplained", async () => {
    await expect(strict(live(0, "not_collecting")).quoteTax(input)).rejects.toThrow("Sales tax is not set up");
    await expect(strict(live(0)).quoteTax(input)).rejects.toThrow("Sales tax is not set up");
  });
  it("accepts $0 only when the provider says the sale is not taxable there", async () => {
    expect(await strict(live(0, "not_subject_to_tax")).quoteTax(input)).toMatchObject({ taxCents: 0, provider: "stripe_tax" });
  });
  it("refuses a Test Mode answer on a real payment", async () => {
    await expect(strict(api(178)).quoteTax(input)).rejects.toThrow("Tax could not be worked out");
  });
});
