// Seller payout eligibility schedule (owner-approved Nov 30, 2026): the steps the database applies until the
// Owner's Dec 18 2026 rule (100% for every seller, 4 hours after delivery) is applied there. The database's
// payout_tier_pct() is the authority; screens ask the server which rule is running (releaseRule below).
export const PAYOUT_TIERS = [
  { key: "new", min: 0, pct: 10, label: "Starter" },
  { key: "bronze", min: 50, pct: 30, label: "Bronze" },
  { key: "silver", min: 75, pct: 70, label: "Silver" },
  { key: "gold", min: 100, pct: 95, label: "Gold" },
] as const;

export type PayoutTierKey = (typeof PAYOUT_TIERS)[number]["key"];

/** Hours after carrier-confirmed delivery before the tier share becomes withdrawable. */
export const DELIVERY_RELEASE_HOURS = 4;
/** Deliveries that get enhanced new-seller screening. */
export const ENHANCED_SCREENING_DELIVERIES = 5;

export function payoutTierFor(deliveries: number) {
  const d = Math.max(0, Math.floor(deliveries || 0));
  let cur: (typeof PAYOUT_TIERS)[number] = PAYOUT_TIERS[0];
  for (const t of PAYOUT_TIERS) if (d >= t.min) cur = t;
  const next = PAYOUT_TIERS.find((t) => t.min > d) ?? null;
  return {
    ...cur,
    next,
    remainingToNext: next ? next.min - d : 0,
  };
}

/** Withdrawable share of one order's seller earnings, in cents. */
export function releasedShareCents(payoutCents: number, pct: number): number {
  return Math.floor((Math.max(0, payoutCents) * Math.min(100, Math.max(0, pct))) / 100);
}

export function releaseAt(carrierDeliveredAt: Date): Date {
  return new Date(carrierDeliveredAt.getTime() + DELIVERY_RELEASE_HOURS * 3_600_000);
}

/**
 * Which explanation a seller sees. `fullRelease` is the server's answer that the database gives every seller 100%.
 * "full": the whole order 4 hours after delivery. "reduced": the 100% rule is running but this account's share is
 * lowered (review or staff adjustment). "tiers": the earlier 10/30/70/95% steps are still what the database applies.
 */
export function releaseRule(fullRelease: boolean, releasePct: number): "full" | "reduced" | "tiers" {
  if (!fullRelease) return "tiers";
  return releasePct >= 100 ? "full" : "reduced";
}
