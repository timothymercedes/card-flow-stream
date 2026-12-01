import { describe, expect, it } from "vitest";
import { sellerLabelShortfallCents } from "./shippingLabelShortfall";

describe("seller pays the app-label shipping shortfall", () => {
  it("deducts only the difference when the buyer pays the $0.80 starting charge", () => {
    expect(sellerLabelShortfallCents(475, 80)).toBe(395);
  });
  it("assigns the full actual label cost to the seller on free shipping", () => {
    expect(sellerLabelShortfallCents(475, 0)).toBe(475);
  });
  it("does not deduct anything when buyer shipping already covers the label", () => {
    expect(sellerLabelShortfallCents(475, 500)).toBe(0);
    expect(sellerLabelShortfallCents(475, 475)).toBe(0);
  });
  it("does not create a deduction for a zero-cost label", () => {
    expect(sellerLabelShortfallCents(0, 80)).toBe(0);
  });
  it("rejects invalid carrier costs and buyer payments instead of hiding bad accounting", () => {
    for (const amount of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => sellerLabelShortfallCents(amount, 80)).toThrow();
      expect(() => sellerLabelShortfallCents(475, amount)).toThrow();
    }
  });
});