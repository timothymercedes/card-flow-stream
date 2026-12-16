import type { PricingRule } from "../bazaarPricing";

/** Owner-required net profit per unit, after actual freight and configured costs. */
export const CJ_MIN_NET_PROFIT_CENTS = 300;
export function cjPricingRule(rule: PricingRule): PricingRule {
  const configured = Number(rule.min_profit_cents);
  if (!Number.isFinite(configured) || configured < 0) throw new Error("Invalid CJ profit rule");
  return { ...rule, min_profit_cents: Math.max(CJ_MIN_NET_PROFIT_CENTS, configured) };
}