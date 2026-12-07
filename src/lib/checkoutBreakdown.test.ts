import { describe, it, expect } from "vitest";
import { chargeLines, chargeTotalCents, itemizedCharge } from "./checkoutBreakdown";

const none = { taxCents: 0, insuranceCents: 0, platformFeeCents: 0, intlFeeCents: 0, processingFeeCents: 0 };

describe("checkout breakdown", () => {
  it("a $2.00 accepted offer with $0.80 card shipping is itemized as $2.00 + $0.80 + processing", () => {
    const lines = itemizedCharge({ ...none, itemsCents: 200, shippingCents: 80, processingFeeCents: 39 }, 319);
    expect(lines.map((l) => [l.key, l.cents])).toEqual([["items", 200], ["shipping", 80], ["processing", 39]]);
  });
  it("never shows a platform fee line when the fee is zero", () => {
    expect(chargeLines({ ...none, itemsCents: 5000, shippingCents: 475 }).some((l) => l.key === "platform_fee")).toBe(false);
  });
  it("the lines always add up to the charge, and a mismatch stops the payment", () => {
    const parts = { itemsCents: 2500, shippingCents: 475, taxCents: 197, insuranceCents: 0, platformFeeCents: 0, intlFeeCents: 100, processingFeeCents: 128 };
    expect(chargeTotalCents(chargeLines(parts))).toBe(3400);
    expect(() => itemizedCharge(parts, 3401)).toThrow();
  });
});
