import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { APPROVED_FEE_SCHEDULE } from "./approvedFeeSchedule";
import { promoDaysRemaining, promoDeliveryProgress, promoDisplayStatus, promoRemainingCents, type PromoDisplayStatus } from "./introPromotion";
import { SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, TIER_WINDOW_MS, eligibleOrderCents, replayTierState, rollingCents, sellingFeeCents, tierByKey, tierForSales, tierNotices, tierOutlook, tierRank, type Delivery, type SellerTierKey, type TierEventKind, type TierState } from "./sellerTiers";

const db = supabaseAdmin as any;
const OPEN_DISPUTE = ["opened", "evidence_pending", "under_review", "escalated"];
const ORDER_COLUMNS = "id,seller_id,amount,shipping_amount,refunded_amount,refunded_at,status,payment_status,delivered_at,paid_at,company_retail,is_giveaway,commission_amount,listings(channel)";
const DAY = 86_400_000;
/** Orders are read this far back: 90 days of tier history, each day needing the 30 days before it. */
const READ_DAYS = 120, REPLAY_DAYS = 90, CHART_DAYS = 60;
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;

type OrderRow = { id: string; seller_id: string; amount: number; shipping_amount: number | null; refunded_amount: number | null; refunded_at: string | null; status: string; payment_status: string; delivered_at: string | null; paid_at: string | null; company_retail: boolean | null; is_giveaway: boolean | null; commission_amount: number | null; listings: { channel: string | null } | null };

/** Every matching order, read to the end. A partial read throws, so a screen never shows a figure that leaves sales out. */
async function readOrders(filter: (q: any) => any, cap: number): Promise<OrderRow[]> {
  const rows: OrderRow[] = [];
  for (let from = 0; ; from += 1000) {
    if (from >= cap) throw new Error("too many orders to total here");
    const page = await filter(db.from("orders").select(ORDER_COLUMNS)).order("id", { ascending: true }).range(from, from + 999);
    if (page.error) throw new Error(page.error.message);
    rows.push(...((page.data ?? []) as OrderRow[]));
    if ((page.data ?? []).length < 1000) return rows;
  }
}
async function openDisputeOrders(orderIds: string[]): Promise<Set<string>> {
  const open = new Set<string>();
  for (let i = 0; i < orderIds.length; i += 200) {
    const d = await db.from("disputes").select("order_id").in("order_id", orderIds.slice(i, i + 200)).in("lifecycle_status", OPEN_DISPUTE);
    if (d.error) throw new Error(d.error.message);
    for (const r of d.data ?? []) open.add(r.order_id as string);
  }
  return open;
}
/** Orders a fraud review removed from qualification. The table exists only once the tier package is applied. */
async function excludedOrders(sellerIds: string[] | null): Promise<Set<string>> {
  const out = new Set<string>();
  if (!SELLER_TIERS_ACTIVE) return out;
  for (let from = 0; ; from += 1000) {
    let q = db.from("seller_tier_excluded_orders").select("order_id").order("order_id", { ascending: true }).range(from, from + 999);
    if (sellerIds) q = q.in("seller_id", sellerIds);
    const page = await q;
    if (page.error) throw new Error(page.error.message);
    for (const r of page.data ?? []) out.add(r.order_id as string);
    if ((page.data ?? []).length < 1000) return out;
  }
}
const asTier = (o: OrderRow, openDispute: boolean, delivered = o.delivered_at, excluded = false) => ({
  amount: o.amount, shippingAmount: o.shipping_amount, refundedAmount: o.refunded_amount, refundedAt: o.refunded_at, status: o.status, paymentStatus: o.payment_status,
  deliveredAt: delivered, channel: o.listings?.channel ?? null, companyRetail: o.company_retail, isGiveaway: o.is_giveaway, openDispute, excluded,
});

const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString());
export type SellerRateEvent = { at: string; kind: TierEventKind; fromTier: SellerTierKey | null; toTier: SellerTierKey; fromRateBps: number | null; toRateBps: number; rollingCents: number; protectedUntil: string | null };
export type SellerPromoProgress = {
  status: Exclude<PromoDisplayStatus, "not_enrolled">; rateBps: number; capCents: number; activatedAt: string | null;
  /** When the first paid sale started the 14 days; null while the offer waits for it. */ firstSaleAt: string | null;
  /** End of the guaranteed 14 days; null before the first paid sale. */ expiresAt: string | null;
  /** Whole days left of the guaranteed 14; null before the first paid sale, 0 once they have passed. */ daysRemaining: number | null;
  /** Eligible successful payments counted toward the extension (delivery not required), and how many end it. */ completedSales: number; minSales: number;
  deliveredCents: number; awaitingDeliveryCents: number; remainingCents: number; savingsCents: number;
};
export type SellerGrowth = {
  /** One point per day for the last 60 days: eligible sales delivered that day and the qualifying balance at its end. */
  series: { day: string; deliveredCents: number; balanceCents: number }[];
  /** The balance on each of the next 30 days if nothing more is delivered (counted sales expiring one by one). */
  projection: { day: string; balanceCents: number }[];
  /** Forecast from the last 14 days of deliveries. */
  pace: { dailyCents: number; balanceIn30DaysCents: number; tier: SellerTierKey; daysToNextTier: number | null };
  community: { followers: number; new30: number; previous30: number } | null;
  deliveredOrders: number | null;
  highestTier: SellerTierKey;
};
export type MySellingRate = {
  tiersActive: boolean; asOf: string;
  /** With the tiers active this is the saved, protected rate. Before activation it is where the seller would stand had the rule run for the last 90 days. */
  current: { tier: SellerTierKey; rateBps: number; source: "tier" | "custom"; earnedAt: string; protectedUntil: string | null; agreementEndsAt: string | null };
  outlook: {
    rollingCents: number; nextTier: SellerTierKey | null; neededForNextCents: number; percentToNext: number; reviewAt: string | null; balanceAtReviewCents: number;
    projectedTier: SellerTierKey; projectedRateBps: number; neededToKeepCents: number; expiring: { in7Cents: number; in14Cents: number; in30Cents: number }; nextTierSavingsCents: number;
  };
  notices: { kind: "near_upgrade" | "at_risk"; tier: SellerTierKey; neededCents: number; reviewAt: string | null }[];
  awaitingDeliveryCents: number;
  last30: { feesChargedCents: number; savingsCents: number };
  history: SellerRateEvent[];
  /** The rule charged today, until the tiers are activated. */
  weeklyRule: { baseRateBps: number; weeklyTierCents: number; upperRateBps: number } | null;
  promo: SellerPromoProgress | null;
  growth: SellerGrowth;
};

async function promoFor(sellerId: string, now: Date): Promise<SellerPromoProgress | null> {
  const found = await db.from("promotion_enrollments").select("id,status,cap_cents,used_cents,rate_bps,activated_at,expires_at").eq("program", "intro_3pct")
    .or(`user_id.eq.${sellerId},linked_user_ids.cs.{${sellerId}}`).order("created_at", { ascending: false }).limit(1);
  if (found.error) throw new Error(found.error.message);
  const e = (found.data ?? [])[0];
  if (!e) return null;
  // The period, the eligible paid-sale count and whether the offer is open come from the database steps that set the fee.
  const read = await db.rpc("intro_promo_progress", { _seller_id: sellerId, _at: now.toISOString() });
  // Until the first-sale package is applied the step does not exist: the enrollment then still runs under the earlier rule
  // (14 days from approval, no extension), read from its own columns. Any other failure shows no figure.
  const stepMissing = !!read.error && (read.error.code === "PGRST202" || read.error.code === "42883");
  if (!stepMissing && (read.error || !read.data || read.data.enrollment_id !== e.id)) throw new Error(read.error?.message ?? "promotion progress unavailable");
  const g = (stepMissing ? { minimum_ends_at: e.expires_at } : read.data) as Record<string, unknown>;
  const p = { status: e.status as string, activatedAt: e.activated_at as string | null, capCents: Number(e.cap_cents), usedCents: Number(e.used_cents), firstSaleAt: (g["first_sale_at"] as string | null) ?? null, minimumEndsAt: (g["minimum_ends_at"] as string | null) ?? null, completedSales: Number(g["completed_sales"] ?? 0), minSales: Number(g["min_sales"] ?? 15) };
  const status = promoDisplayStatus(p, now);
  if (status === "not_enrolled") return null;
  const usage = await db.from("promotion_order_usage").select("order_id,promo_cents,returned_cents,commission_cents,standard_commission_cents").eq("enrollment_id", e.id).eq("status", "applied").order("order_id", { ascending: true }).limit(1000);
  if (usage.error) throw new Error(usage.error.message);
  const rows = (usage.data ?? []) as any[];
  if (rows.length >= 1000) throw new Error("too many promotion sales to total here");
  const delivered = new Set<string>();
  for (let i = 0; i < rows.length; i += 200) {
    const o = await db.from("orders").select("id,delivered_at,carrier_delivered_at").in("id", rows.slice(i, i + 200).map((r) => r.order_id));
    if (o.error) throw new Error(o.error.message);
    for (const r of o.data ?? []) if (r.delivered_at || r.carrier_delivered_at) delivered.add(r.id);
  }
  const progress = promoDeliveryProgress(rows.map((r) => ({ promoCents: Number(r.promo_cents), returnedCents: Number(r.returned_cents ?? 0), delivered: delivered.has(r.order_id) })));
  return {
    status, rateBps: Number(e.rate_bps) || 300, capCents: p.capCents, activatedAt: p.activatedAt, firstSaleAt: p.firstSaleAt, expiresAt: p.minimumEndsAt,
    daysRemaining: promoDaysRemaining(p, now), completedSales: p.completedSales, minSales: p.minSales,
    deliveredCents: progress.deliveredCents, awaitingDeliveryCents: progress.onTheWayCents, remainingCents: promoRemainingCents(p, now),
    savingsCents: rows.reduce((s, r) => s + Math.max(0, Number(r.standard_commission_cents) - Number(r.commission_cents)), 0),
  };
}

async function count(q: any): Promise<number> { const r = await q; if (r.error) throw new Error(r.error.message); return Number(r.count ?? 0); }

/** The saved tier and its history, once the tier package is applied. Asking brings the tier up to date first. */
async function savedTier(sellerId: string, now: Date): Promise<{ state: TierState; source: "tier" | "custom"; rateBps: number; agreementEndsAt: string | null; events: SellerRateEvent[] }> {
  const r = await db.rpc("seller_selling_rate", { _seller_id: sellerId, _at: now.toISOString() });
  if (r.error || !r.data) throw new Error(r.error?.message ?? "selling rate unavailable");
  const d = r.data as Record<string, unknown>, ms = (v: unknown) => (v ? Date.parse(String(v)) : null);
  const tier = tierByKey(String(d["tier"]));
  const state: TierState = { tier: tier.key, rateBps: Number(d["tier_rate_bps"] ?? d["rate_bps"]), earnedAt: ms(d["earned_at"]) ?? now.getTime(), protectedUntil: ms(d["protected_until"]), evaluatedAt: ms(d["evaluated_at"]) ?? now.getTime(), rollingCents: Number(d["rolling_cents"] ?? 0) };
  const e = await db.from("seller_tier_events").select("at,kind,from_tier,to_tier,from_rate_bps,to_rate_bps,rolling_cents,protected_until").eq("seller_id", sellerId).order("at", { ascending: false }).order("created_at", { ascending: false }).limit(200);
  if (e.error) throw new Error(e.error.message);
  const events = ((e.data ?? []) as any[]).map((x): SellerRateEvent => ({ at: x.at, kind: x.kind, fromTier: x.from_tier ? tierByKey(x.from_tier).key : null, toTier: tierByKey(x.to_tier).key, fromRateBps: x.from_rate_bps, toRateBps: x.to_rate_bps, rollingCents: Number(x.rolling_cents), protectedUntil: x.protected_until }));
  return { state, source: d["source"] === "custom" ? "custom" : "tier", rateBps: Number(d["rate_bps"]), agreementEndsAt: (d["agreement_ends_at"] as string | null) ?? null, events };
}

/** A seller's own selling rate, rolling balance, protection, outlook, history, growth figures and promotion progress. Every figure comes from saved orders, followers and promotion records. */
export async function mySellingRate(sellerId: string, now = new Date()): Promise<MySellingRate> {
  const t = now.getTime(), since = new Date(t - READ_DAYS * DAY).toISOString();
  const orders = await readOrders((q) => q.eq("seller_id", sellerId).eq("payment_status", "paid").or(`delivered_at.gte.${since},delivered_at.is.null`), 50_000);
  const [open, excluded] = await Promise.all([openDisputeOrders(orders.map((o) => o.id)), excludedOrders([sellerId])]);
  const deliveries: Delivery[] = [];
  let awaitingDeliveryCents = 0, feesChargedCents = 0, standardFeeCents = 0;
  for (const o of orders) {
    const eligible = eligibleOrderCents(asTier(o, open.has(o.id), o.delivered_at, excluded.has(o.id)));
    if (eligible > 0 && o.delivered_at) deliveries.push({ at: Date.parse(o.delivered_at), cents: eligible });
    if (!o.delivered_at) awaitingDeliveryCents += eligibleOrderCents(asTier(o, open.has(o.id), o.paid_at, excluded.has(o.id)));
    // Fees actually charged on the last 30 days of sales, and what the Standard rate would have charged on the same sales.
    if (o.paid_at && Date.parse(o.paid_at) > t - TIER_WINDOW_MS && o.commission_amount != null) {
      const merchandise = eligibleOrderCents(asTier(o, false, o.paid_at));
      if (merchandise > 0) { feesChargedCents += cents(o.commission_amount); standardFeeCents += sellingFeeCents(merchandise, STANDARD_RATE_BPS); }
    }
  }
  let state: TierState, events: SellerRateEvent[], source: "tier" | "custom" = "tier", rateBps: number, agreementEndsAt: string | null = null;
  if (SELLER_TIERS_ACTIVE) {
    const saved = await savedTier(sellerId, now);
    state = saved.state; events = saved.events; source = saved.source; rateBps = saved.rateBps; agreementEndsAt = saved.agreementEndsAt;
  } else {
    const replay = replayTierState(deliveries, t - REPLAY_DAYS * DAY, t);
    state = replay.state; rateBps = state.rateBps;
    events = replay.events.filter((e) => e.kind !== "start").reverse().map((e): SellerRateEvent => ({ ...e, at: new Date(e.at).toISOString(), protectedUntil: iso(e.protectedUntil) }));
  }
  const outlook = tierOutlook(state, deliveries, t);
  const series = Array.from({ length: CHART_DAYS }, (_, n) => {
    const end = t - (CHART_DAYS - 1 - n) * DAY;
    return { day: new Date(end).toISOString(), deliveredCents: deliveries.reduce((s, d) => (d.at <= end && d.at > end - DAY ? s + d.cents : s), 0), balanceCents: rollingCents(deliveries, end) };
  });
  const projection = Array.from({ length: 30 }, (_, n) => ({ day: new Date(t + (n + 1) * DAY).toISOString(), balanceCents: rollingCents(deliveries, t + (n + 1) * DAY) }));
  const dailyCents = Math.round(deliveries.reduce((s, d) => (d.at <= t && d.at > t - 14 * DAY ? s + d.cents : s), 0) / 14);
  let daysToNextTier: number | null = null;
  if (outlook.next && dailyCents > 0) for (let d = 1; d <= 30; d++) if (rollingCents(deliveries, t + d * DAY) + dailyCents * d >= outlook.next.minCents) { daysToNextTier = d; break; }
  let community: SellerGrowth["community"] = null, deliveredOrders: number | null = null;
  try {
    const follows = () => db.from("follows").select("follower_id", { count: "exact", head: true }).eq("followee_id", sellerId);
    const [followers, new30, new60, delivered] = await Promise.all([
      count(follows()), count(follows().gte("created_at", new Date(t - 30 * DAY).toISOString())), count(follows().gte("created_at", new Date(t - 60 * DAY).toISOString())),
      count(db.from("orders").select("id", { count: "exact", head: true }).eq("seller_id", sellerId).eq("payment_status", "paid").not("delivered_at", "is", null)),
    ]);
    community = { followers, new30, previous30: Math.max(0, new60 - new30) }; deliveredOrders = delivered;
  } catch (e) { console.error("seller growth counts unreadable", (e as Error).message); }
  const c = APPROVED_FEE_SCHEDULE.commission;
  return {
    tiersActive: SELLER_TIERS_ACTIVE, asOf: now.toISOString(),
    current: { tier: state.tier, rateBps, source, earnedAt: new Date(state.earnedAt).toISOString(), protectedUntil: iso(state.protectedUntil), agreementEndsAt },
    outlook: {
      rollingCents: outlook.rollingCents, nextTier: outlook.next?.key ?? null, neededForNextCents: outlook.neededForNextCents, percentToNext: outlook.percentToNext, reviewAt: iso(outlook.reviewAt),
      balanceAtReviewCents: outlook.balanceAtReviewCents, projectedTier: outlook.projectedTier, projectedRateBps: outlook.projectedRateBps, neededToKeepCents: outlook.neededToKeepCents,
      expiring: outlook.expiring, nextTierSavingsCents: outlook.nextTierSavingsCents,
    },
    notices: tierNotices(state, outlook, t).map((n) => ({ kind: n.kind, tier: n.tier, neededCents: n.neededCents, reviewAt: n.kind === "at_risk" ? iso(n.reviewAt) : null })),
    awaitingDeliveryCents, last30: { feesChargedCents, savingsCents: Math.max(0, standardFeeCents - feesChargedCents) },
    history: events,
    weeklyRule: SELLER_TIERS_ACTIVE ? null : { baseRateBps: Math.round(c.baseRate * 10_000), weeklyTierCents: c.weeklyTierCents, upperRateBps: Math.round(c.upperRate * 10_000) },
    promo: await promoFor(sellerId, now),
    growth: {
      series, projection, pace: { dailyCents, balanceIn30DaysCents: dailyCents * 30, tier: tierForSales(dailyCents * 30).key, daysToNextTier },
      community, deliveredOrders, highestTier: [state.tier, ...events.map((e) => e.toTier)].reduce((a, b) => (tierRank(a) >= tierRank(b) ? a : b)),
    },
  };
}

export type OwnerSellerStanding = { sellerId: string; username: string | null; rollingCents: number; tier: SellerTierKey; rateBps: number; protectedUntil: string | null; projectedTier: SellerTierKey; projectedRateBps: number; neededToKeepCents: number };
export type OwnerSellerPricing = { tiersActive: boolean; asOf: string; sellers: OwnerSellerStanding[]; sellerCount: number; rollingTotalCents: number; protectedCount: number; tierCounts: Record<SellerTierKey, number>; agreementsReady: boolean };

/** Owner only (checked by the caller): every seller's rolling 30-day balance, tier, protection and what the next review will see. */
export async function ownerSellerPricing(now = new Date()): Promise<OwnerSellerPricing> {
  const t = now.getTime();
  const orders = await readOrders((q) => q.eq("payment_status", "paid").gte("delivered_at", new Date(t - READ_DAYS * DAY).toISOString()), 50_000);
  const [open, excluded] = await Promise.all([openDisputeOrders(orders.map((o) => o.id)), excludedOrders(null)]);
  const bySeller = new Map<string, Delivery[]>();
  for (const o of orders) {
    const eligible = eligibleOrderCents(asTier(o, open.has(o.id), o.delivered_at, excluded.has(o.id)));
    if (eligible <= 0 || !o.delivered_at) continue;
    const list = bySeller.get(o.seller_id) ?? []; list.push({ at: Date.parse(o.delivered_at), cents: eligible }); bySeller.set(o.seller_id, list);
  }
  const ids = [...bySeller.keys()], names = new Map<string, string>(), saved = new Map<string, TierState>();
  for (let i = 0; i < ids.length; i += 200) {
    const p = await db.from("profiles").select("id,username").in("id", ids.slice(i, i + 200));
    if (p.error) throw new Error(p.error.message);
    for (const r of p.data ?? []) if (r.username) names.set(r.id, r.username);
    if (!SELLER_TIERS_ACTIVE) continue;
    const st = await db.from("seller_tier_status").select("seller_id,tier,rate_bps,earned_at,protected_until,evaluated_at,rolling_cents").in("seller_id", ids.slice(i, i + 200));
    if (st.error) throw new Error(st.error.message);
    for (const r of st.data ?? []) saved.set(r.seller_id, { tier: tierByKey(r.tier).key, rateBps: r.rate_bps, earnedAt: Date.parse(r.earned_at), protectedUntil: r.protected_until ? Date.parse(r.protected_until) : null, evaluatedAt: Date.parse(r.evaluated_at), rollingCents: Number(r.rolling_cents) });
  }
  const tierCounts: Record<SellerTierKey, number> = { standard: 0, bronze: 0, silver: 0, gold: 0, platinum: 0, diamond: 0, elite: 0 };
  const sellers = ids.map((id): OwnerSellerStanding => {
    const deliveries = bySeller.get(id)!, state = saved.get(id) ?? replayTierState(deliveries, t - REPLAY_DAYS * DAY, t).state, o = tierOutlook(state, deliveries, t);
    tierCounts[state.tier] += 1;
    return { sellerId: id, username: names.get(id) ?? null, rollingCents: o.rollingCents, tier: state.tier, rateBps: state.rateBps, protectedUntil: iso(state.protectedUntil), projectedTier: o.projectedTier, projectedRateBps: o.projectedRateBps, neededToKeepCents: o.neededToKeepCents };
  }).sort((a, b) => b.rollingCents - a.rollingCents);
  return {
    tiersActive: SELLER_TIERS_ACTIVE, asOf: now.toISOString(), sellers: sellers.slice(0, 200), sellerCount: sellers.length, rollingTotalCents: sellers.reduce((s, x) => s + x.rollingCents, 0),
    protectedCount: sellers.filter((s) => s.protectedUntil != null).length, tierCounts, agreementsReady: SELLER_TIERS_ACTIVE,
  };
}

/** Read-only estimate for preview and test checkouts: the rate the seller's deliveries of the last 90 days earn under the rolling rule. Writes nothing. */
export async function previewTierRateBps(sellerId: string, now = new Date()): Promise<number> {
  const t = now.getTime();
  const orders = await readOrders((q) => q.eq("seller_id", sellerId).eq("payment_status", "paid").gte("delivered_at", new Date(t - READ_DAYS * DAY).toISOString()), 50_000);
  const [open, excluded] = await Promise.all([openDisputeOrders(orders.map((o) => o.id)), excludedOrders([sellerId])]);
  const deliveries = orders.flatMap((o) => { const c = eligibleOrderCents(asTier(o, open.has(o.id), o.delivered_at, excluded.has(o.id))); return c > 0 && o.delivered_at ? [{ at: Date.parse(o.delivered_at), cents: c }] : []; });
  return replayTierState(deliveries, t - REPLAY_DAYS * DAY, t).state.rateBps;
}
