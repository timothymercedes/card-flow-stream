/**
 * Simple US sales tax rate lookup by state (origin-based, simplified).
 * Returns a decimal rate, e.g. 0.0625 = 6.25%. Non-US returns 0 (handled
 * separately via intl processing / customs).
 *
 * NOTE: This is a stopgap flat-rate table. Real production tax requires
 * Stripe Tax or TaxJar for nexus + local jurisdiction accuracy.
 */
const US_STATE_RATES: Record<string, number> = {
  AL: 0.04, AK: 0.0, AZ: 0.056, AR: 0.065, CA: 0.0725, CO: 0.029,
  CT: 0.0635, DE: 0.0, FL: 0.06, GA: 0.04, HI: 0.04, ID: 0.06,
  IL: 0.0625, IN: 0.07, IA: 0.06, KS: 0.065, KY: 0.06, LA: 0.0445,
  ME: 0.055, MD: 0.06, MA: 0.0625, MI: 0.06, MN: 0.06875, MS: 0.07,
  MO: 0.04225, MT: 0.0, NE: 0.055, NV: 0.0685, NH: 0.0, NJ: 0.06625,
  NM: 0.05125, NY: 0.04, NC: 0.0475, ND: 0.05, OH: 0.0575, OK: 0.045,
  OR: 0.0, PA: 0.06, RI: 0.07, SC: 0.06, SD: 0.042, TN: 0.07,
  TX: 0.0625, UT: 0.0485, VT: 0.06, VA: 0.053, WA: 0.065, WV: 0.06,
  WI: 0.05, WY: 0.04, DC: 0.06,
};

export function salesTaxRate(country?: string | null, state?: string | null): number {
  const c = String(country || "").toUpperCase();
  if (c && c !== "US" && c !== "USA") return 0;
  const s = String(state || "").trim().toUpperCase();
  if (!s) return 0;
  return US_STATE_RATES[s] ?? 0;
}

export function calculateTaxCents(taxableCents: number, country?: string | null, state?: string | null): number {
  const rate = salesTaxRate(country, state);
  if (rate <= 0 || taxableCents <= 0) return 0;
  return Math.round(taxableCents * rate);
}

/** Current checkout provider taxes merchandise plus shipping, rounded per order. */
export function calculateOrderTaxCents(itemCents: number, shippingCents: number, country?: string | null, state?: string | null): number {
  return calculateTaxCents(Math.max(0, Math.round(itemCents + shippingCents)), country, state);
}
