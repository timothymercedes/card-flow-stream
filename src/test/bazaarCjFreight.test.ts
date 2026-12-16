import { describe, expect, it } from "vitest";
import { allocateCjCheckoutFreight } from "@/lib/bazaarCheckout";
const rule = { markup_percent: 30, markup_fixed_cents: 0, min_profit_cents: 200, min_margin_percent: 0, shipping_cost_cents: 0, fee_percent: 0, fee_fixed_cents: 0, other_cost_cents: 0, round_to_cents: 1 };
describe("Owner-approved exact whole-order CJ freight", () => {
  it("charges no extra shopper shipping and counts an exact two-unit quote only once", () => {
    expect(allocateCjCheckoutFreight([{ quantity: 2, unitPriceCents: 1100, itemCostCents: 500 }], 501, rule)).toEqual([{ freightTotalCents: 501, unitFreightCeilingCents: 251, profitTotalCents: 699, belowFloor: false }]);
  });
  it("allocates the whole-order quote across mixed quantities without losing or multiplying cents", () => {
    const shares = allocateCjCheckoutFreight([{ quantity: 1, unitPriceCents: 1500, itemCostCents: 500 }, { quantity: 3, unitPriceCents: 1500, itemCostCents: 500 }], 701, rule);
    expect(shares.map(x => x.freightTotalCents)).toEqual([176, 525]); expect(shares.reduce((sum, x) => sum + x.freightTotalCents, 0)).toBe(701);
  });
  it("preserves the per-unit profit floor at the exact boundary and rejects one extra cent", () => {
    const lines = [{ quantity: 2, unitPriceCents: 1000, itemCostCents: 500 }];
    expect(allocateCjCheckoutFreight(lines, 400, rule)[0]?.belowFloor).toBe(false);
    expect(allocateCjCheckoutFreight(lines, 401, rule)[0]?.belowFloor).toBe(true);
  });
  it.each([-1, 0.5, NaN, Infinity])("refuses unusable quoted freight %s", cost => { expect(() => allocateCjCheckoutFreight([{ quantity: 1, unitPriceCents: 1000, itemCostCents: 500 }], cost, rule)).toThrow("confirmed freight"); });
});
