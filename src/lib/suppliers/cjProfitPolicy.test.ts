import { describe, expect, it } from "vitest";
import { cjPricingRule } from "./cjProfitPolicy";
import { profitBreakdown } from "./cjImport";
const rule = { markup_percent: 0, markup_fixed_cents: 0, min_profit_cents: 200, min_margin_percent: 0, shipping_cost_cents: 0, fee_percent: 0, fee_fixed_cents: 0, other_cost_cents: 0, round_to_cents: 1 };
describe("CJ three-dollar minimum net profit", () => {
  it("raises legacy two-dollar settings without changing them", () => {
    expect(cjPricingRule(rule).min_profit_cents).toBe(300);
    expect(rule.min_profit_cents).toBe(200);
  });
  it("preserves a stricter configured minimum", () => expect(cjPricingRule({ ...rule, min_profit_cents: 500 }).min_profit_cents).toBe(500));
  it("rejects a $2.99 override and accepts exactly $3 after freight", () => {
    expect(profitBreakdown(500, 200, rule, 999).belowFloor).toBe(true);
    expect(profitBreakdown(500, 200, rule, 1000)).toMatchObject({ netProfitCents: 300, belowFloor: false, minProfitCents: 300 });
  });
  it.each([NaN, Infinity, -1])("refuses invalid configured minimum %s", value => expect(() => cjPricingRule({ ...rule, min_profit_cents: value })).toThrow());
});