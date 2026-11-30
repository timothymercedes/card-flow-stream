import { describe, expect, it } from "vitest";
import { priceBandCents } from "./shopFilters";
import { uniqueProductIds } from "./bazaar";

describe("shop price bands", () => {
  it("Under $25 stops just below $25", () => expect(priceBandCents("0-25")).toEqual({ minCents: 0, maxCents: 2499 }));
  it("$100+ has no upper bound", () => expect(priceBandCents("100-")).toEqual({ minCents: 10000 }));
  it("unknown band applies no filter", () => expect(priceBandCents("abc")).toEqual({}));
});
describe("price-ordered products", () => {
  it("keeps the first (cheapest-ordered) position for each product", () =>
    expect(uniqueProductIds([{ product_id: "a" }, { product_id: "b" }, { product_id: "a" }, { product_id: "c" }])).toEqual(["a", "b", "c"]));
});
