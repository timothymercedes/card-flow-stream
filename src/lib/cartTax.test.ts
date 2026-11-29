import { describe, expect, it } from "vitest";
import { calculateOrderTaxCents } from "./salesTax";
import { quoteTax } from "./tax/taxProvider.server";

describe("cart and checkout tax parity", () => {
  it.each([
    [1999, 500, "US", "OH", 144],
    [1999, 0, "US", "OH", 115],
    [2000, 500, "US", "OH", 144],
    [1999, 500, "US", "OR", 0],
    [1999, 500, "CA", "ON", 0],
  ])("merchandise %i + shipping %i at %s/%s yields %i cents", async (itemCents, shippingCents, buyerCountry, buyerState, expected) => {
    const cart = calculateOrderTaxCents(itemCents, shippingCents, buyerCountry, buyerState);
    const checkout = await quoteTax({ itemCents, shippingCents, buyerCountry, buyerState });
    expect(cart).toBe(expected);
    expect(checkout.taxCents).toBe(expected);
  });

  it("rounds grouped purchases per order, not on their aggregate", async () => {
    const orders = [{ itemCents: 5, shippingCents: 0 }, { itemCents: 5, shippingCents: 0 }];
    const cart = orders.reduce((sum, o) => sum + calculateOrderTaxCents(o.itemCents, o.shippingCents, "US", "OH"), 0);
    const checkout = await Promise.all(orders.map(o => quoteTax({ ...o, buyerCountry: "US", buyerState: "OH" })));
    expect(cart).toBe(0);
    expect(checkout.reduce((sum, q) => sum + q.taxCents, 0)).toBe(0);
  });
});