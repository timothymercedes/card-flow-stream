/**
 * Universal seller tiers with a rolling 30-day qualification and 30-day selling rate protection (Owner directive,
 * Dec 17 2026; replaces the calendar-month model, which was never charged). Pure and client-safe.
 *
 * Each eligible delivered sale counts toward a seller's qualifying balance for 30 days (720 hours) from its delivery.
 * Reaching a threshold unlocks the tier at once and protects that rate for 30 days: sales that expire meanwhile do not
 * raise the fee. A higher tier reached during protection starts a new 30 days. When protection ends the balance is
 * reassessed: still qualifying renews it, otherwise the seller moves to the tier the balance earns. Marketplace and
 * Live count together and every category follows the same table. Separate from payout release tiers and any reserve.
 *
 * ACTIVE since Dec 22 2026 (Owner approval): the database package is live as migration 0281 and every real sale is
 * priced by these tiers. Orders charged before that keep the weekly fee they were given. Switch off only with
 * release-candidates/seller-rolling-tiers/recovery.sql together with setting this back to false (keeps every record).
 * The numbers and the walk below are the same as the database package (sellerTiers.test.ts keeps them equal).
 */
export const SELLER_TIERS_ACTIVE = true;
export const SELLER_TIERS_VERSION = "2026-12-17.2";
export const TIER_WINDOW_DAYS = 30;
export const PROTECTION_DAYS = 30;
/** 720 real hours, so the window never depends on a clock change. */
export const TIER_WINDOW_MS = TIER_WINDOW_DAYS * 24 * 3_600_000;
export const PROTECTION_MS = PROTECTION_DAYS * 24 * 3_600_000;

export type SellerTierKey = "standard" | "bronze" | "silver" | "gold" | "platinum" | "diamond" | "elite";
export type SellerTier = { key: SellerTierKey; name: string; minCents: number; rateBps: number };

export const SELLER_TIERS: readonly SellerTier[] = [
  { key: "standard", name: "Standard", minCents: 0, rateBps: 800 },
  { key: "bronze", name: "Bronze", minCents: 1_500_000, rateBps: 700 },
  { key: "silver", name: "Silver", minCents: 3_500_000, rateBps: 600 },
  { key: "gold", name: "Gold", minCents: 6_500_000, rateBps: 500 },
  { key: "platinum", name: "Platinum", minCents: 10_000_000, rateBps: 450 },
  { key: "diamond", name: "Diamond", minCents: 15_000_000, rateBps: 400 },
  { key: "elite", name: "Elite", minCents: 20_000_000, rateBps: 300 },
];
const STANDARD = SELLER_TIERS[0]!;
export const STANDARD_RATE_BPS = STANDARD.rateBps;
export const LOWEST_TIER = SELLER_TIERS[SELLER_TIERS.length - 1]!;

const cents = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

/** The tier a qualifying balance earns. */
export function tierForSales(eligibleCents: number): SellerTier {
  const c = cents(eligibleCents);
  let found = STANDARD;
  for (const t of SELLER_TIERS) if (c >= t.minCents) found = t;
  return found;
}
export function tierByKey(key: string | null | undefined): SellerTier { return SELLER_TIERS.find((t) => t.key === key) ?? STANDARD; }
export const tierRank = (key: string | null | undefined) => Math.max(0, SELLER_TIERS.findIndex((t) => t.key === key));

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

/** What makes an order count toward the balance. One rule, shared by the screens and (in SQL) by the database package. */
export type TierOrder = {
  amount: number | string | null; shippingAmount: number | string | null; refundedAmount?: number | string | null; refundedAt?: string | null;
  status: string | null; paymentStatus: string | null; deliveredAt: string | null; channel?: string | null; companyRetail?: boolean | null; isGiveaway?: boolean | null;
  openDispute?: boolean; excluded?: boolean;
};
const toCents = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100) || 0;
export function eligibleOrderCents(o: TierOrder): number {
  if (o.paymentStatus !== "paid" || !o.deliveredAt || o.refundedAt) return 0;
  if (["cancelled", "canceled", "refunded"].includes(String(o.status ?? ""))) return 0;
  if (o.channel && o.channel !== "marketplace") return 0;
  if (o.companyRetail || o.isGiveaway || o.openDispute || o.excluded) return 0;
  return Math.max(0, toCents(o.amount) - toCents(o.shippingAmount) - toCents(o.refundedAmount));
}

/** One eligible delivered sale: when it was delivered (ms) and its eligible merchandise. */
export type Delivery = { at: number; cents: number };

/** Qualifying balance at a moment: sales delivered in the 720 hours up to and including it. */
export function rollingCents(deliveries: readonly Delivery[], at: number): number {
  let sum = 0;
  for (const d of deliveries) if (d.at <= at && d.at > at - TIER_WINDOW_MS) sum += cents(d.cents);
  return sum;
}

export type TierState = { tier: SellerTierKey; rateBps: number; earnedAt: number; protectedUntil: number | null; evaluatedAt: number; rollingCents: number };
export type TierEventKind = "start" | "upgrade" | "renewal" | "downgrade" | "protection_removed";
export type TierEvent = { at: number; kind: TierEventKind; fromTier: SellerTierKey | null; toTier: SellerTierKey; fromRateBps: number | null; toRateBps: number; rollingCents: number; protectedUntil: number | null };

/** A seller's first tier check (same as the database's first seller_tier_refresh). */
export function startTierState(deliveries: readonly Delivery[], at: number): { state: TierState; events: TierEvent[] } {
  const balance = rollingCents(deliveries, at), t = tierForSales(balance), until = tierRank(t.key) > 0 ? at + PROTECTION_MS : null;
  return {
    state: { tier: t.key, rateBps: t.rateBps, earnedAt: at, protectedUntil: until, evaluatedAt: at, rollingCents: balance },
    events: [{ at, kind: "start", fromTier: null, toTier: t.key, fromRateBps: null, toRateBps: t.rateBps, rollingCents: balance, protectedUntil: until }],
  };
}

/**
 * Brings a tier up to date at `at`, walking through every delivery and every end of protection since the last check in
 * time order. The same walk as the database's seller_tier_refresh, so the result does not depend on how often it runs.
 */
export function advanceTierState(from: TierState, deliveries: readonly Delivery[], at: number): { state: TierState; events: TierEvent[] } {
  const s: TierState = { ...from }, events: TierEvent[] = [];
  if (at <= s.evaluatedAt) return { state: s, events };
  const times = [...new Set(deliveries.map((d) => d.at))].sort((a, b) => a - b);
  for (let guard = 0; guard <= times.length + 400; guard++) {
    const nextDelivery = times.find((t) => t > s.evaluatedAt && t <= at);
    const expiry = s.protectedUntil != null && s.protectedUntil <= at ? s.protectedUntil : undefined;
    const candidates = [nextDelivery, expiry].filter((v): v is number => v !== undefined);
    const point = candidates.length ? Math.min(...candidates) : at;
    const balance = rollingCents(deliveries, point), q = tierForSales(balance);
    if (tierRank(q.key) > tierRank(s.tier)) {
      events.push({ at: point, kind: "upgrade", fromTier: s.tier, toTier: q.key, fromRateBps: s.rateBps, toRateBps: q.rateBps, rollingCents: balance, protectedUntil: point + PROTECTION_MS });
      s.tier = q.key; s.rateBps = q.rateBps; s.earnedAt = point; s.protectedUntil = point + PROTECTION_MS;
    } else if (s.protectedUntil != null && point >= s.protectedUntil) {
      if (q.key === s.tier) {
        events.push({ at: point, kind: "renewal", fromTier: s.tier, toTier: s.tier, fromRateBps: s.rateBps, toRateBps: s.rateBps, rollingCents: balance, protectedUntil: point + PROTECTION_MS });
        s.protectedUntil = point + PROTECTION_MS;
      } else {
        const until = tierRank(q.key) > 0 ? point + PROTECTION_MS : null;
        events.push({ at: point, kind: "downgrade", fromTier: s.tier, toTier: q.key, fromRateBps: s.rateBps, toRateBps: q.rateBps, rollingCents: balance, protectedUntil: until });
        s.tier = q.key; s.rateBps = q.rateBps; s.earnedAt = point; s.protectedUntil = until;
      }
    }
    s.evaluatedAt = Math.max(s.evaluatedAt, point); s.rollingCents = balance;
    if (point >= at) break;
  }
  return { state: s, events };
}

/** The tier a seller would hold at `to` had the rule been running since `from`. Used for display before activation; writes nothing. */
export function replayTierState(deliveries: readonly Delivery[], from: number, to: number): { state: TierState; events: TierEvent[] } {
  const start = startTierState(deliveries, from), rest = advanceTierState(start.state, deliveries, to);
  return { state: rest.state, events: [...start.events, ...rest.events] };
}

export type TierOutlook = {
  rollingCents: number; next: SellerTier | null; neededForNextCents: number; percentToNext: number;
  /** When protection ends and the balance is reassessed; null when the seller is on Standard (nothing to protect). */
  reviewAt: number | null;
  /** Sales already delivered that will still count at the review. */
  balanceAtReviewCents: number; projectedTier: SellerTierKey; projectedRateBps: number; neededToKeepCents: number;
  /** Counted sales that stop counting in the next 7, 14 and 30 days. */
  expiring: { in7Cents: number; in14Cents: number; in30Cents: number };
  /** What the next tier would save on the same 30 days of sales. */
  nextTierSavingsCents: number;
};

/** Where a seller stands now and what the next review will see, from sales already delivered. */
export function tierOutlook(state: TierState, deliveries: readonly Delivery[], now: number): TierOutlook {
  const balance = rollingCents(deliveries, now), current = tierByKey(state.tier);
  const next = SELLER_TIERS[tierRank(current.key) + 1] ?? null;
  const reviewAt = state.protectedUntil;
  const atReview = reviewAt == null ? balance : rollingCents(deliveries.filter((d) => d.at <= now), reviewAt);
  const projected = reviewAt == null ? current : tierRank(tierForSales(atReview).key) >= tierRank(current.key) ? current : tierForSales(atReview);
  const leaving = (days: number) => deliveries.reduce((s, d) => (d.at <= now && d.at > now - TIER_WINDOW_MS && d.at + TIER_WINDOW_MS <= now + days * 86_400_000 ? s + cents(d.cents) : s), 0);
  const span = next ? next.minCents - current.minCents : 1;
  return {
    rollingCents: balance, next, neededForNextCents: next ? Math.max(0, next.minCents - balance) : 0,
    percentToNext: next ? Math.min(100, Math.max(0, Math.floor(((balance - current.minCents) / span) * 100))) : 100,
    reviewAt, balanceAtReviewCents: atReview, projectedTier: projected.key, projectedRateBps: projected.rateBps,
    neededToKeepCents: reviewAt == null ? 0 : Math.max(0, current.minCents - atReview),
    expiring: { in7Cents: leaving(7), in14Cents: leaving(14), in30Cents: leaving(30) },
    nextTierSavingsCents: next ? Math.max(0, sellingFeeCents(balance, current.rateBps) - sellingFeeCents(balance, next.rateBps)) : 0,
  };
}

/** Advance notices a seller should get: close to the next tier, or about to lose a protected tier. */
export type TierNotice = { kind: "near_upgrade"; tier: SellerTierKey; neededCents: number } | { kind: "at_risk"; tier: SellerTierKey; neededCents: number; reviewAt: number };
export const NEAR_UPGRADE_SHARE = 0.9;
export const AT_RISK_DAYS = 7;
export function tierNotices(state: TierState, outlook: TierOutlook, now: number): TierNotice[] {
  const out: TierNotice[] = [];
  if (outlook.next && outlook.neededForNextCents > 0 && outlook.rollingCents >= outlook.next.minCents * NEAR_UPGRADE_SHARE) out.push({ kind: "near_upgrade", tier: outlook.next.key, neededCents: outlook.neededForNextCents });
  if (outlook.reviewAt != null && outlook.neededToKeepCents > 0 && outlook.reviewAt - now <= AT_RISK_DAYS * 86_400_000) out.push({ kind: "at_risk", tier: state.tier, neededCents: outlook.neededToKeepCents, reviewAt: outlook.reviewAt });
  return out;
}

/** Illustrative comparison used by the public calculator: an 8% selling fee plus 2.9% and $0.30 of seller-paid processing per sale. An example only, not any company's rate. */
export const ILLUSTRATIVE_TRADITIONAL = { feeBps: 800, processingBps: 290, processingFixedCents: 30 } as const;

/** `salesCents` is 30 days of sales; the yearly figure is twelve such periods. */
export function estimateSellerEarnings(input: { salesCents: number; transactions: number; rateBps: number; includeSellerProcessing?: boolean }) {
  const sales = cents(input.salesCents), n = Math.max(0, Math.floor(Number.isFinite(input.transactions) ? input.transactions : 0));
  const processing = Math.round((sales * ILLUSTRATIVE_TRADITIONAL.processingBps) / 10_000) + n * ILLUSTRATIVE_TRADITIONAL.processingFixedCents;
  const pullbidFeeCents = sellingFeeCents(sales, input.rateBps);
  const pullbidProcessingCents = input.includeSellerProcessing ? processing : 0;
  const traditionalFeeCents = sellingFeeCents(sales, ILLUSTRATIVE_TRADITIONAL.feeBps) + processing;
  const pullbidTotalCents = pullbidFeeCents + pullbidProcessingCents;
  const periodSavingsCents = Math.max(0, traditionalFeeCents - pullbidTotalCents);
  return {
    pullbidFeeCents, pullbidProcessingCents, traditionalFeeCents,
    pullbidEarningsCents: Math.max(0, sales - pullbidTotalCents), traditionalEarningsCents: Math.max(0, sales - traditionalFeeCents),
    periodSavingsCents, annualSavingsCents: periodSavingsCents * 12,
  };
}
