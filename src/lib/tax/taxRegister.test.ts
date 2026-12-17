import { describe, expect, it } from "vitest";
import { providerCollecting, readRegisterDecision } from "./taxRegister";
import { applyRegisterDecision, TAX_NOT_SET_UP_MESSAGE, type TaxQuote } from "./taxProvider.server";

const quote = (taxCents: number): TaxQuote => ({ taxCents, taxableSubtotalCents: 2080, taxRateBps: 0, jurisdiction: taxCents ? "US-NY (New York)" : null, provider: "stripe_tax", country: "US", state: "NY" });

describe("state tax register: what checkout does with each answer", () => {
  it("Stripe is collecting when it returns tax, or explains a $0 by the item itself", () => {
    expect(providerCollecting(131, [])).toBe(true);
    expect(providerCollecting(0, ["product_exempt"])).toBe(true);
    expect(providerCollecting(0, ["zero_rated", "not_collecting"])).toBe(true);
  });
  it("an unregistered place, a place with no tax, or an unexplained $0 is never 'collecting'", () => {
    for (const reasons of [[], ["not_collecting"], ["not_subject_to_tax"], ["not_supported", "not_collecting"]]) expect(providerCollecting(0, reasons)).toBe(false);
  });
  it("registered: the buyer is charged exactly Stripe's amount", () => {
    expect(applyRegisterDecision(quote(131), { action: "collect", reason: "registered" }).taxCents).toBe(131);
  });
  it("no obligation / no sales tax: the sale goes through without tax and keeps the recorded reason", () => {
    expect(applyRegisterDecision(quote(0), { action: "allow_no_tax", reason: "no_obligation: below threshold" })).toMatchObject({ taxCents: 0, jurisdiction: null, noTaxReason: "no_obligation: below threshold" });
  });
  it("a sale is never allowed without tax when Stripe returned an amount", () => {
    expect(() => applyRegisterDecision(quote(50), { action: "allow_no_tax", reason: "no_obligation: x" })).toThrow(TAX_NOT_SET_UP_MESSAGE);
  });
  it("registration required, unknown, or any unreadable answer stops the payment", () => {
    for (const d of [{ action: "block", reason: "registration_required" }, { action: "block", reason: "unknown_obligation" }, null, {}, { action: "exempt" }, "collect"])
      expect(() => applyRegisterDecision(quote(131), readRegisterDecision(d))).toThrow(TAX_NOT_SET_UP_MESSAGE);
    expect(readRegisterDecision({ action: "weird", reason: "x" })).toEqual({ action: "block", reason: "calculation_failed" });
  });
});
