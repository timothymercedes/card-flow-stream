// Destination-based sales tax rules: the tax place is always where the goods are delivered.
export type ShipTo = { country?: string | null; state?: string | null; postalCode?: string | null; line1?: string | null; city?: string | null };
/** line1 and city are sent when known, so county, city and special-district tax is worked out for the exact street address. */
export type Destination = { country: string; state: string; postalCode: string; line1?: string; city?: string };
export type DestinationResult = { ok: true; destination: Destination } | { ok: false; reason: "missing_destination" | "unsupported_country" };

/** The tax address is the ship-to address. No fallback to seller, profile or IP location. */
export function resolveTaxDestination(shipTo: ShipTo | null | undefined): DestinationResult {
  const country = (shipTo?.country ?? "").trim().toUpperCase();
  const state = (shipTo?.state ?? "").trim().toUpperCase();
  const postalCode = (shipTo?.postalCode ?? "").trim();
  if (!country || !postalCode) return { ok: false, reason: "missing_destination" };
  if (country !== "US") return { ok: false, reason: "unsupported_country" };
  if (!/^[A-Z]{2}$/.test(state) || !/^\d{5}(-\d{4})?$/.test(postalCode)) return { ok: false, reason: "missing_destination" };
  const line1 = (shipTo?.line1 ?? "").trim().slice(0, 200), city = (shipTo?.city ?? "").trim().slice(0, 100);
  return { ok: true, destination: { country, state, postalCode, ...(line1.length >= 3 && city ? { line1, city } : {}) } };
}

export type JurisdictionRate = { name: string; rateBps: number };
export type TaxInput = {
  merchandiseCents: number;
  shippingCents: number;
  /** Seller-funded discount already taken off merchandise is NOT added back. */
  jurisdictions: readonly JurisdictionRate[];
  shippingTaxable: boolean;
};
export type TaxBreakdown = { taxableCents: number; totalTaxCents: number; lines: { name: string; taxCents: number }[] };

/** Integer-cent tax: one rounding for the combined rate, then split so the lines always add up to the total. */
export function computeDestinationTax(input: TaxInput): TaxBreakdown {
  for (const v of [input.merchandiseCents, input.shippingCents]) {
    if (!Number.isInteger(v) || v < 0) throw new Error("amounts must be whole, non-negative cents");
  }
  for (const j of input.jurisdictions) {
    if (!Number.isInteger(j.rateBps) || j.rateBps < 0 || j.rateBps > 2000) throw new Error("rate out of range");
  }
  const taxableCents = input.merchandiseCents + (input.shippingTaxable ? input.shippingCents : 0);
  const totalBps = input.jurisdictions.reduce((s, j) => s + j.rateBps, 0);
  const totalTaxCents = Math.floor((taxableCents * totalBps + 5000) / 10000);
  let remaining = totalTaxCents;
  const lines = input.jurisdictions.map((j, i) => {
    const last = i === input.jurisdictions.length - 1;
    const taxCents = last ? remaining : Math.min(remaining, Math.floor((taxableCents * j.rateBps + 5000) / 10000));
    remaining -= taxCents;
    return { name: j.name, taxCents };
  });
  return { taxableCents, totalTaxCents, lines };
}
