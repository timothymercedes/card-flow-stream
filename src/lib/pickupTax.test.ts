import { describe, expect, it } from "vitest";
import { quotePickupTax, type PickupTaxApi } from "./pickupTax.server";

const place = { address: "77 Elm Street", city: "Buffalo", state: "NY", postalCode: "14216", country: "US" };
const api = (answer: Partial<Awaited<ReturnType<PickupTaxApi["calculations"]["create"]>>>, seen?: (p: any) => void): PickupTaxApi => ({
  calculations: { create: async (p) => { seen?.(p); return { id: "taxcalc_1", livemode: false, currency: "usd", tax_amount_exclusive: 0, ...answer }; } },
});
const line = (amount: number, reason = "standard_rated", name = "New York") => ({ amount, taxability_reason: reason, jurisdiction: { display_name: name, level: "state" } });

describe("pickup sales tax", () => {
  it("asks the tax service about the seller's full street address, not a state or a ZIP alone", async () => {
    let sent: any;
    const r = await quotePickupTax(api({ tax_amount_exclusive: 350, line_items: { data: [{ amount_tax: 350, tax_breakdown: [line(160), line(190, "standard_rated", "Erie County")] }] } }, (p) => { sent = p; }),
      { environment: "sandbox", orderRef: "o1", place, merchandiseCents: 4000 });
    expect(sent.customer_details.address).toEqual({ line1: "77 Elm Street", city: "Buffalo", state: "NY", postal_code: "14216", country: "US" });
    expect(r).toEqual({ ok: true, taxCents: 350, reference: "taxcalc_1", jurisdiction: "US-NY (New York, Erie County)" });
  });
  it("accepts a real $0 (an exempt item) but never 'we do not collect there' or an unexplained $0", async () => {
    const zero = (reason: string) => api({ tax_amount_exclusive: 0, line_items: { data: [{ amount_tax: 0, tax_breakdown: [line(0, reason)] }] } });
    expect((await quotePickupTax(zero("product_exempt"), { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).ok).toBe(true);
    expect(await quotePickupTax(zero("not_collecting"), { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "not_set_up" });
    expect(await quotePickupTax(api({ tax_amount_exclusive: 0, line_items: { data: [] } }), { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "tax_unavailable" });
  });
  it("stops instead of guessing when the service fails, the lines do not add up, or the answer is from the wrong environment", async () => {
    const down: PickupTaxApi = { calculations: { create: async () => { throw new Error("down"); } } };
    expect(await quotePickupTax(down, { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "tax_unavailable" });
    expect(await quotePickupTax(api({ tax_amount_exclusive: 350, line_items: { data: [{ amount_tax: 350, tax_breakdown: [line(100)] }] } }), { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "tax_unavailable" });
    expect(await quotePickupTax(api({ livemode: true, tax_amount_exclusive: 350, line_items: { data: [{ amount_tax: 350, tax_breakdown: [line(350)] }] } }), { environment: "sandbox", orderRef: "o", place, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "tax_unavailable" });
  });
  it("refuses an incomplete or foreign pickup place without calling the service", async () => {
    let called = false; const a = api({}, () => { called = true; });
    expect(await quotePickupTax(a, { environment: "sandbox", orderRef: "o", place: { ...place, address: "" }, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "bad_place" });
    expect(await quotePickupTax(a, { environment: "sandbox", orderRef: "o", place: { ...place, country: "CA" }, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "bad_place" });
    expect(await quotePickupTax(a, { environment: "sandbox", orderRef: "o", place: { ...place, postalCode: "1421" }, merchandiseCents: 4000 })).toMatchObject({ ok: false, reason: "bad_place" });
    expect(called).toBe(false);
  });
});
