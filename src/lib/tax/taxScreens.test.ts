import { describe, expect, it } from "vitest";
import { sellerTaxFormDecision, summarizeTaxHeld } from "./taxScreens";

describe("seller tax form: when it may save", () => {
  it("stays closed unless released, stored and handed off are all true", () => {
    expect(sellerTaxFormDecision({ released: undefined, storageReady: true, handOffReady: true }).open).toBe(false);
    expect(sellerTaxFormDecision({ released: "TRUE", storageReady: true, handOffReady: true }).open).toBe(false);
    expect(sellerTaxFormDecision({ released: "true", storageReady: false, handOffReady: true }).open).toBe(false);
    expect(sellerTaxFormDecision({ released: "true", storageReady: true, handOffReady: false }).open).toBe(false);
    expect(sellerTaxFormDecision({ released: "true", storageReady: true, handOffReady: true })).toEqual({ open: true, notice: "" });
  });
});
describe("owner tax screen: tax held by state", () => {
  const row = (state: string | null, tax: number, refunded = 0, provider = "state_table") => ({ seller_id: "s", amount: 10, tax_cents: tax, refunded_tax_cents: refunded, tax_state: state, tax_provider: provider, paid_at: "2026-05-01T00:00:00Z" });
  it("held = collected minus refunded, never below zero, and orders without tax are left out", () => {
    const s = summarizeTaxHeld([row("ny", 800), row("NY", 200, 200), row("CA", 500, 900), row("TX", 0), row(null, 50)]);
    expect(s.states).toEqual([
      { state: "NY", provider: "state_table", orders: 2, collectedCents: 1000, refundedCents: 200, heldCents: 800 },
      { state: "Unknown", provider: "state_table", orders: 1, collectedCents: 50, refundedCents: 0, heldCents: 50 },
      { state: "CA", provider: "state_table", orders: 1, collectedCents: 500, refundedCents: 500, heldCents: 0 },
    ]);
    expect(s.totalHeldCents).toBe(850);
  });
  it("separates tax collected under the flat estimate from provider-calculated tax", () => {
    const s = summarizeTaxHeld([row("NY", 800), row("NY", 300, 0, "stripe_tax")]);
    expect(s).toMatchObject({ totalHeldCents: 1100, estimatedCents: 800 });
  });
});
