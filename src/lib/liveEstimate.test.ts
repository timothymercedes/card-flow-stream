import { describe, expect, it } from "vitest";
import { liveEstimatedTotalCents } from "./liveEstimate";

describe("live estimated total", () => {
  it("adds shipping to the bid and card processing: $1.00 + $0.78 + $0.05 = $1.83", () => {
    expect(liveEstimatedTotalCents({ bidCents: 100, shippingCents: 78, fallbackProcessingCents: 0, preview: { buyerTotal: 105, shippingCents: 78, taxCents: 0 } })).toBe(183);
  });
  it("adds sales tax on top when the server has worked it out", () => {
    expect(liveEstimatedTotalCents({ bidCents: 100, shippingCents: 78, fallbackProcessingCents: 0, preview: { buyerTotal: 105, shippingCents: 78, taxCents: 16 } })).toBe(199);
  });
  it("uses the server's shipping, not the page's, when they differ", () => {
    expect(liveEstimatedTotalCents({ bidCents: 100, shippingCents: 500, fallbackProcessingCents: 0, preview: { buyerTotal: 100, shippingCents: 0, taxCents: 0 } })).toBe(100);
  });
  it("before the server answers, adds the three parts it can see", () => {
    expect(liveEstimatedTotalCents({ bidCents: 100, shippingCents: 78, fallbackProcessingCents: 5, preview: null })).toBe(183);
  });
});
