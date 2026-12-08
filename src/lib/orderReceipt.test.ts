import { describe, it, expect } from "vitest";
import { receiptBreakdown } from "./orderReceipt";

describe("payment receipt", () => {
  it("a $2.00 accepted offer shows the offer, $0.80 shipping, tax and the processing fee, adding up to the charge", () => {
    const r = receiptBreakdown({ amount: 2.8, shipping_amount: 0.8, tax_cents: 22, platform_fee_cents: 0, buyer_processing_fee_cents: 40, final_charged_total_cents: 342 });
    expect(r.parts).toEqual([{ label: "Item", cents: 200 }, { label: "Shipping", cents: 80 }, { label: "Sales tax", cents: 22 }, { label: "Card processing fee", cents: 40 }]);
    expect(r.parts.reduce((a, p) => a + p.cents, 0)).toBe(r.totalCents);
    expect(r.parts.some((p) => p.label === "Platform fee")).toBe(false);
  });
  it("an amount the order does not name is listed as other charges, so the lines still add up", () => {
    const r = receiptBreakdown({ amount: 50, shipping_amount: 5, tax_cents: 0, buyer_processing_fee_cents: 190, final_charged_total_cents: 5390 });
    expect(r.parts.find((p) => p.label === "Other charges")?.cents).toBe(200);
    expect(r.parts.reduce((a, p) => a + p.cents, 0)).toBe(5390);
  });
  it("an older order with no recorded charge shows only its own amount", () => {
    expect(receiptBreakdown({ amount: 12.5, shipping_amount: 2.5 })).toEqual({ parts: [{ label: "Item", cents: 1000 }, { label: "Shipping", cents: 250 }], totalCents: 1250 });
  });
  it("never lists parts that add up to more than was charged", () => {
    expect(receiptBreakdown({ amount: 10, shipping_amount: 1, tax_cents: 500, final_charged_total_cents: 1100 })).toEqual({ parts: [], totalCents: 1100 });
  });
});
