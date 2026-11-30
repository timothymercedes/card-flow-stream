import { describe, expect, it } from "vitest";
import { isPromotionPackage } from "./promotionPackages";

describe("stream promotion packages", () => {
  it("accepts only the fixed server packages", () => {
    expect(isPromotionPackage(500)).toBe(true);
    expect(isPromotionPackage(5000)).toBe(true);
    expect(isPromotionPackage(501)).toBe(false);
    expect(isPromotionPackage(50000)).toBe(false);
  });
});
