import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { APPROVED_FEE_SCHEDULE } from "./approvedFeeSchedule";
import { promoDeliveryProgress, promoDisplayStatus, promoExpiresAt, promoRemainingCents } from "./introPromotion";
import { SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, easternMonthStart, eligibleOrderCents, sellingFeeCents, tierByKey, tierForSales, type SellerTierKey } from "./sellerTiers";

const db = supabaseAdmin as any;
const OPEN_DISPUTE = ["opened", "evidence_pending", "under_review", "escalated"];
const ORDER_COLUMNS = "id,seller_id,amount,shipping_amount,refunded_amount,refunded_at,status,payment_status,delivered_at,paid_at,company_retail,is_giveaway,commission_amount,listings(channel)";
const HISTORY_MONTHS = 6;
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
const asTier = (o: OrderRow, openDispute: boolean, delivered = o.delivered_at) => ({
  amount: o.amount, shippingAmount: o.shipping_amount, refundedAmount: o.refunded_amount, refundedAt: o.refunded_at, status: o.status, paymentStatus: o.payment_status,
  deliveredAt: delivered, channel: o.listings?.channel ?? null, companyRetail: o.company_retail, isGiveaway: o.is_giveaway, openDispute,
});

export type SellerRateMonth = { monthStart: string; eligibleCents: number; tier: SellerTierKey; rateBps: number };
export type SellerPromoProgress = {
  status: "eligible" | "active" | "cap_reached" | "expired" | "revoked"; rateBps: number; capCents: number; activatedAt: string | null; expiresAt: string | null; daysRemaining: number | null;
  deliveredCents: number; awaitingDeliveryCents: number; remainingCents: number; savingsCents: number;
};
export type MySellingRate = {
  tiersActive: boolean; periodStart: string; periodEnd: string;
  /** The rate charged this month under the monthly tiers (from the database once active; otherwise what last month's delivered sales would earn). */
  current: { tier: SellerTierKey; rateBps: number; source: "tier" | "custom"; basisCents: number; agreementEndsAt: string | null };
  thisMonth: { deliveredCents: number; awaitingDeliveryCents: number; feesChargedCents: number; savingsCents: number };
  history: SellerRateMonth[];
  /** The rule charged today, until the monthly tiers are activated. */
  weeklyRule: { baseRateBps: number; weeklyTierCents: number; upperRateBps: number } | null;
  promo: SellerPromoProgress | null;
};

async function promoFor(sellerId: string, now: Date): Promise<SellerPromoProgress | null> {
  const found = await db.from("promotion_enrollments").select("id,status,cap_cents,used_cents,rate_bps,activated_at,expires_at").eq("program", "intro_3pct")
    .or(`user_id.eq.${sellerId},linked_user_ids.cs.{${sellerId}}`).order("created_at", { ascending: false }).limit(1);
  if (found.error) throw new Error(found.error.message);
  const e = (found.data ?? [])[0];
  if (!e) return null;
  const p = { status: e.status as string, activatedAt: e.activated_at as string | null, capCents: Number(e.cap_cents), usedCents: Number(e.used_cents) };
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
  const expires = p.activatedAt ? promoExpiresAt(p.activatedAt) : null;
  return {
    status, rateBps: Number(e.rate_bps) || 300, capCents: p.capCents, activatedAt: p.activatedAt, expiresAt: expires ? expires.toISOString() : null,
    daysRemaining: status === "active" && expires ? Math.max(0, Math.ceil((expires.getTime() - now.getTime()) / 86_400_000)) : status === "eligible" ? null : 0,
    deliveredCents: progress.deliveredCents, awaitingDeliveryCents: progress.onTheWayCents, remainingCents: promoRemainingCents(p, now),
    savingsCents: rows.reduce((s, r) => s + Math.max(0, Number(r.standard_commission_cents) - Number(r.commission_cents)), 0),
  };
}

/** A seller's own selling rate, tier progress, history and promotion progress. Every figure comes from saved orders and promotion records. */
export async function mySellingRate(sellerId: string, now = new Date()): Promise<MySellingRate> {
  const monthStart = easternMonthStart(now), nextStart = easternMonthStart(now, 1), since = easternMonthStart(now, -HISTORY_MONTHS).toISOString();
  const orders = await readOrders((q) => q.eq("seller_id", sellerId).eq("payment_status", "paid").or(`delivered_at.gte.${since},paid_at.gte.${monthStart.toISOString()},and(delivered_at.is.null,paid_at.gte.${since})`), 20_000);
  const open = await openDisputeOrders(orders.map((o) => o.id));
  const byMonth = new Map<string, number>();
  let awaitingDeliveryCents = 0, feesChargedCents = 0, standardFeeCents = 0;
  for (const o of orders) {
    const eligible = eligibleOrderCents(asTier(o, open.has(o.id)));
    if (eligible > 0 && o.delivered_at) {
      const key = easternMonthStart(new Date(o.delivered_at)).toISOString();
      byMonth.set(key, (byMonth.get(key) ?? 0) + eligible);
    }
    if (!o.delivered_at) awaitingDeliveryCents += eligibleOrderCents(asTier(o, open.has(o.id), o.paid_at));
    // Fees actually charged on this month's sales, and what the Standard rate would have charged on the same sales.
    if (o.paid_at && Date.parse(o.paid_at) >= monthStart.getTime() && o.commission_amount != null) {
      const merchandise = eligibleOrderCents(asTier(o, false, o.paid_at));
      if (merchandise > 0) { feesChargedCents += cents(o.commission_amount); standardFeeCents += sellingFeeCents(merchandise, STANDARD_RATE_BPS); }
    }
  }
  const history: SellerRateMonth[] = [];
  for (let i = HISTORY_MONTHS; i >= 1; i--) {
    const m = easternMonthStart(now, -i).toISOString(), c = byMonth.get(m) ?? 0, t = tierForSales(c);
    history.push({ monthStart: m, eligibleCents: c, tier: t.key, rateBps: t.rateBps });
  }
  const lastMonthCents = history[history.length - 1]?.eligibleCents ?? 0;
  let current: MySellingRate["current"] = { tier: tierForSales(lastMonthCents).key, rateBps: tierForSales(lastMonthCents).rateBps, source: "tier", basisCents: lastMonthCents, agreementEndsAt: null };
  if (SELLER_TIERS_ACTIVE) {
    const r = await db.rpc("seller_selling_rate", { _seller_id: sellerId, _at: now.toISOString() });
    if (r.error || !r.data) throw new Error(r.error?.message ?? "selling rate unavailable");
    const d = r.data as Record<string, unknown>;
    current = { tier: tierByKey(String(d["tier"])).key, rateBps: Number(d["rate_bps"]), source: d["source"] === "custom" ? "custom" : "tier", basisCents: Number(d["eligible_cents"] ?? 0), agreementEndsAt: (d["agreement_ends_at"] as string | null) ?? null };
  }
  const c = APPROVED_FEE_SCHEDULE.commission;
  return {
    tiersActive: SELLER_TIERS_ACTIVE, periodStart: monthStart.toISOString(), periodEnd: nextStart.toISOString(), current,
    thisMonth: { deliveredCents: byMonth.get(monthStart.toISOString()) ?? 0, awaitingDeliveryCents, feesChargedCents, savingsCents: Math.max(0, standardFeeCents - feesChargedCents) },
    history,
    weeklyRule: SELLER_TIERS_ACTIVE ? null : { baseRateBps: Math.round(c.baseRate * 10_000), weeklyTierCents: c.weeklyTierCents, upperRateBps: Math.round(c.upperRate * 10_000) },
    promo: await promoFor(sellerId, now),
  };
}

export type OwnerSellerStanding = { sellerId: string; username: string | null; lastMonthCents: number; thisMonthCents: number; tier: SellerTierKey; rateBps: number; projectedTier: SellerTierKey; projectedRateBps: number };
export type OwnerSellerPricing = { tiersActive: boolean; periodStart: string; previousStart: string; sellers: OwnerSellerStanding[]; sellerCount: number; lastMonthTotalCents: number; thisMonthTotalCents: number; agreementsReady: boolean };

/** Owner only (checked by the caller): every seller's delivered sales last month and this month, and the tier each earns. */
export async function ownerSellerPricing(now = new Date()): Promise<OwnerSellerPricing> {
  const monthStart = easternMonthStart(now), previous = easternMonthStart(now, -1);
  const orders = await readOrders((q) => q.eq("payment_status", "paid").gte("delivered_at", previous.toISOString()), 50_000);
  const open = await openDisputeOrders(orders.map((o) => o.id));
  const totals = new Map<string, { last: number; current: number }>();
  for (const o of orders) {
    const eligible = eligibleOrderCents(asTier(o, open.has(o.id)));
    if (eligible <= 0 || !o.delivered_at) continue;
    const t = totals.get(o.seller_id) ?? { last: 0, current: 0 };
    if (Date.parse(o.delivered_at) >= monthStart.getTime()) t.current += eligible; else t.last += eligible;
    totals.set(o.seller_id, t);
  }
  const ids = [...totals.keys()], names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const p = await db.from("profiles").select("id,username").in("id", ids.slice(i, i + 200));
    if (p.error) throw new Error(p.error.message);
    for (const r of p.data ?? []) if (r.username) names.set(r.id, r.username);
  }
  const sellers = ids.map((id): OwnerSellerStanding => {
    const t = totals.get(id)!, tier = tierForSales(t.last), projected = tierForSales(t.current);
    return { sellerId: id, username: names.get(id) ?? null, lastMonthCents: t.last, thisMonthCents: t.current, tier: tier.key, rateBps: tier.rateBps, projectedTier: projected.key, projectedRateBps: projected.rateBps };
  }).sort((a, b) => b.thisMonthCents + b.lastMonthCents - (a.thisMonthCents + a.lastMonthCents));
  return {
    tiersActive: SELLER_TIERS_ACTIVE, periodStart: monthStart.toISOString(), previousStart: previous.toISOString(), sellers: sellers.slice(0, 200), sellerCount: sellers.length,
    lastMonthTotalCents: sellers.reduce((s, x) => s + x.lastMonthCents, 0), thisMonthTotalCents: sellers.reduce((s, x) => s + x.thisMonthCents, 0), agreementsReady: SELLER_TIERS_ACTIVE,
  };
}

/** Read-only estimate for preview and test checkouts: the tier last month's delivered sales earn. Writes nothing. */
export async function previewMonthlyRateBps(sellerId: string, now = new Date()): Promise<number> {
  const from = easternMonthStart(now, -1).toISOString(), to = easternMonthStart(now).toISOString();
  const orders = await readOrders((q) => q.eq("seller_id", sellerId).eq("payment_status", "paid").gte("delivered_at", from).lt("delivered_at", to), 20_000);
  const open = await openDisputeOrders(orders.map((o) => o.id));
  return tierForSales(orders.reduce((s, o) => s + eligibleOrderCents(asTier(o, open.has(o.id))), 0)).rateBps;
}
