/**
 * Universal monthly selling fee tiers (Owner directive, Dec 17 2026). Pure and client-safe.
 *
 * A seller's eligible delivered merchandise sales in one Eastern-Time calendar month set the selling fee for the whole
 * following month. Marketplace and Live count together and every category follows the same table. These tiers are
 * separate from payout release tiers and from any reserve.
 *
 * PREPARED, NOT ACTIVE: real sales are still charged under the weekly rule in feePolicy.ts until the Owner approves
 * activation. Activation is three things done together: the seller-monthly-tiers database package, this switch, and a
 * release. The numbers here are the same numbers the database package uses (sellerTiers.test.ts keeps them equal).
 */
export const SELLER_TIERS_ACTIVE = false;
export const SELLER_TIERS_VERSION = "2026-12-17";

export type SellerTierKey = "standard" | "bronze" | "silver" | "gold" | "platinum" | "diamond";
export type SellerTier = { key: SellerTierKey; name: string; minCents: number; rateBps: number };

export const SELLER_TIERS: readonly SellerTier[] = [
  { key: "standard", name: "Standard", minCents: 0, rateBps: 800 },
  { key: "bronze", name: "Bronze", minCents: 1_000_000, rateBps: 700 },
  { key: "silver", name: "Silver", minCents: 2_000_000, rateBps: 600 },
  { key: "gold", name: "Gold", minCents: 3_500_000, rateBps: 500 },
  { key: "platinum", name: "Platinum", minCents: 5_000_000, rateBps: 400 },
  { key: "diamond", name: "Diamond", minCents: 7_500_000, rateBps: 300 },
];
export const STANDARD_TIER = SELLER_TIERS[0]!;
export const STANDARD_RATE_BPS = STANDARD_TIER.rateBps;

const cents = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

/** The tier earned by a month's eligible delivered sales. */
export function tierForSales(eligibleCents: number): SellerTier {
  const c = cents(eligibleCents);
  let found = STANDARD_TIER;
  for (const t of SELLER_TIERS) if (c >= t.minCents) found = t;
  return found;
}
export function tierByKey(key: string | null | undefined): SellerTier { return SELLER_TIERS.find((t) => t.key === key) ?? STANDARD_TIER; }

/** The next tier up, how much more is needed to reach it and how far along the seller is. Null fields at the top tier. */
export function tierProgress(eligibleCents: number): { tier: SellerTier; next: SellerTier | null; neededCents: number; percent: number } {
  const c = cents(eligibleCents), tier = tierForSales(c);
  const next = SELLER_TIERS[SELLER_TIERS.indexOf(tier) + 1] ?? null;
  if (!next) return { tier, next: null, neededCents: 0, percent: 100 };
  const span = next.minCents - tier.minCents;
  return { tier, next, neededCents: next.minCents - c, percent: Math.min(100, Math.max(0, Math.floor(((c - tier.minCents) / span) * 100))) };
}

/** Selling fee for one sale at a rate, in whole cents (same rounding as the database). */
export const sellingFeeCents = (saleCents: number, rateBps: number) => Math.round((cents(saleCents) * rateBps) / 10_000);
export const ratePct = (rateBps: number) => `${rateBps / 100}%`;

/** 00:00 America/New_York on the first day of the month containing `at`, moved by whole months (DST-aware). */
export function easternMonthStart(at: Date, offsetMonths = 0): Date {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).formatToParts(at).map((p) => [p.type, p.value]));
  const first = Date.UTC(Number(parts["year"]), Number(parts["month"]) - 1 + offsetMonths, 1);
  for (const hours of [5, 4]) {
    const candidate = new Date(first + hours * 3_600_000);
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(candidate);
    if (Number(hour) === 0) return candidate;
  }
  return new Date(first + 5 * 3_600_000);
}

/** What makes an order count toward a month. One rule, shared by the screens and (in SQL) by the database package. */
export type TierOrder = {
  amount: number | string | null; shippingAmount: number | string | null; refundedAmount?: number | string | null; refundedAt?: string | null;
  status: string | null; paymentStatus: string | null; deliveredAt: string | null; channel?: string | null; companyRetail?: boolean | null; isGiveaway?: boolean | null; openDispute?: boolean;
};
const toCents = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100) || 0;
export function eligibleOrderCents(o: TierOrder): number {
  if (o.paymentStatus !== "paid" || !o.deliveredAt || o.refundedAt) return 0;
  if (["cancelled", "canceled", "refunded"].includes(String(o.status ?? ""))) return 0;
  if (o.channel && o.channel !== "marketplace") return 0;
  if (o.companyRetail || o.isGiveaway || o.openDispute) return 0;
  return Math.max(0, toCents(o.amount) - toCents(o.shippingAmount) - toCents(o.refundedAmount));
}

/** Illustrative comparison used by the public calculator: an 8% selling fee plus 2.9% and $0.30 of seller-paid processing per sale. An example only, not any company's rate. */
export const ILLUSTRATIVE_TRADITIONAL = { feeBps: 800, processingBps: 290, processingFixedCents: 30 } as const;

export function estimateSellerEarnings(input: { monthlySalesCents: number; transactions: number; rateBps: number; includeSellerProcessing?: boolean }) {
  const sales = cents(input.monthlySalesCents), n = Math.max(0, Math.floor(Number.isFinite(input.transactions) ? input.transactions : 0));
  const processing = Math.round((sales * ILLUSTRATIVE_TRADITIONAL.processingBps) / 10_000) + n * ILLUSTRATIVE_TRADITIONAL.processingFixedCents;
  const pullbidFeeCents = sellingFeeCents(sales, input.rateBps);
  const pullbidProcessingCents = input.includeSellerProcessing ? processing : 0;
  const traditionalFeeCents = sellingFeeCents(sales, ILLUSTRATIVE_TRADITIONAL.feeBps) + processing;
  const pullbidTotalCents = pullbidFeeCents + pullbidProcessingCents;
  const monthlySavingsCents = Math.max(0, traditionalFeeCents - pullbidTotalCents);
  return {
    pullbidFeeCents, pullbidProcessingCents, traditionalFeeCents,
    pullbidEarningsCents: Math.max(0, sales - pullbidTotalCents), traditionalEarningsCents: Math.max(0, sales - traditionalFeeCents),
    monthlySavingsCents, annualSavingsCents: monthlySavingsCents * 12,
  };
}
