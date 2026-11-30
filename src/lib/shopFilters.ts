/** Shared shopping price brackets (whole dollars) used by Bazaar filter chips. */
export const BAZAAR_PRICE_BANDS = [
  { value: "0-25", label: "Under $25" },
  { value: "25-50", label: "$25 – $50" },
  { value: "50-100", label: "$50 – $100" },
  { value: "100-", label: "$100+" },
] as const;

/** Convert a "min-max" dollar band into cent bounds; unknown values mean no price filter. */
export function priceBandCents(band: string | undefined): { minCents?: number; maxCents?: number } {
  const hit = BAZAAR_PRICE_BANDS.find((b) => b.value === band);
  if (!hit) return {};
  const [lo, hi] = hit.value.split("-");
  const out: { minCents?: number; maxCents?: number } = {};
  if (lo) out.minCents = Number(lo) * 100;
  if (hi) out.maxCents = Number(hi) * 100 - 1;
  return out;
}
