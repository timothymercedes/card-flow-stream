import { describe, expect, it } from "vitest";
import { cartOrderSums, cartQuoteFromFees } from "./cartQuote";

describe("cart total shown before payment", () => {
  it("a single card ships for $0.80 and that is kept apart from the item price", () => {
    expect(cartOrderSums([{ amount: 2.8, shipping_amount: 0.8 }])).toEqual({ itemsCents: 200, shippingCents: 80, insuranceCents: 0 });
  });
  it("the total is the sum of every listed line, to the cent", () => {
    const q = cartQuoteFromFees({ itemsCents: 200, shippingCents: 80, insuranceCents: 0, taxCents: 11, platformFeeCents: 0, intlFeeCents: 0, buyerProcessingFeeCents: 39, sellerPaysProcessing: false, taxNote: null, taxProvider: "state_table" });
    expect(q.totalCents).toBe(330);
    expect(q.lines.reduce((a, l) => a + l.cents, 0)).toBe(q.totalCents);
    expect(q.lines.map((l) => l.key)).toEqual(["items", "shipping", "tax", "processing"]);
  });
  it("when the seller pays card processing the buyer's processing amount is zero", () => {
    const q = cartQuoteFromFees({ itemsCents: 200, shippingCents: 80, insuranceCents: 0, taxCents: 0, platformFeeCents: 0, intlFeeCents: 0, buyerProcessingFeeCents: 0, sellerPaysProcessing: true, taxNote: null, taxProvider: null });
    expect(q.processingFeeCents).toBe(0);
    expect(q.totalCents).toBe(280);
  });
  it("tax that cannot be shown yet is left out of the total and flagged, never guessed", () => {
    const q = cartQuoteFromFees({ itemsCents: 1000, shippingCents: 80, insuranceCents: 0, taxCents: null, platformFeeCents: 0, intlFeeCents: 0, buyerProcessingFeeCents: 0, sellerPaysProcessing: true, taxNote: "Add your shipping address to see sales tax.", taxProvider: null });
    expect(q.taxCents).toBeNull();
    expect(q.totalCents).toBe(1080);
    expect(q.taxNote).toMatch(/address/);
  });
});
