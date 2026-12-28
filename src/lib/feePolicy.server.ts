import { easternWeekStart, nextLiveTransactionIndex } from "./feePolicy";
import { SELLER_TIERS_ACTIVE, sellingFeeCents } from "./sellerTiers";

/** Seller's eligible Marketplace + Live sales so far this ET week (merchandise only). */
export async function sellerPriorWeekSalesCents(admin: any, sellerId: string, now = new Date()): Promise<number> {
  const since = easternWeekStart(now).toISOString();
  const { data } = await admin
    .from("orders")
    .select("amount,shipping_amount,refunded_at,status,listing_id,listings(channel)")
    .eq("seller_id", sellerId)
    .eq("payment_status", "paid")
    .gte("paid_at", since);
  return ((data ?? []) as any[]).reduce((sum, o) => {
    const channel = o.listings?.channel;
    if (channel && channel !== "marketplace") return sum; // PB Store / Bazaar excluded
    if (o.refunded_at || ["cancelled", "canceled", "refunded"].includes(String(o.status))) return sum;
    return sum + Math.max(0, Math.round(Number(o.amount || 0) * 100) - Math.round(Number(o.shipping_amount || 0) * 100));
  }, 0);
}

/** Next payment-transaction number for this buyer in this live stream. */
export async function liveTransactionIndex(admin: any, buyerId: string, streamId: string): Promise<number> {
  const { data } = await admin
    .from("orders")
    .select("id,stripe_payment_intent_id")
    .eq("buyer_id", buyerId)
    .eq("stream_id", streamId)
    .eq("payment_status", "paid");
  return nextLiveTransactionIndex((data ?? []) as any[]);
}

/**
 * Per-order seller commission. When `persist` is true each order is allocated through the
 * row-locked, idempotent DB allocator so concurrent checkouts and retries never share the
 * $500 base tier. Sandbox / preview checks use a read-only estimate and write nothing.
 */
export async function allocateOrderCommissions(
  admin: any,
  sellerId: string,
  orders: { id: string; itemCents: number }[],
  persist: boolean,
  tiers: boolean = SELLER_TIERS_ACTIVE,
  rateSnapshots?: Map<string, number>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  // Rolling selling fee tiers (prepared Dec 17 2026; off until the Owner approves activation). The seller's protected
  // tier rate, kept on the order for good. With the switch on and the database step missing, checkout stops here
  // rather than charge a fee under the wrong rule.
  if (tiers && !persist) {
    const { previewTierRateBps } = await import("./sellerRate.server");
    const rateBps = await previewTierRateBps(sellerId);
    for (const o of orders) { out.set(o.id, sellingFeeCents(o.itemCents, rateBps)); rateSnapshots?.set(o.id, rateBps / 10_000); }
    return out;
  }
  if (!persist) {
    const { tieredCommissionCents } = await import("./feePolicy");
    let running = await sellerPriorWeekSalesCents(admin, sellerId);
    for (const o of orders) {
      out.set(o.id, tieredCommissionCents(running, o.itemCents));
      running += Math.max(0, o.itemCents);
    }
    return out;
  }
  for (const o of orders) {
    const { data, error } = await admin.rpc(tiers ? "allocate_seller_tier_commission" : "allocate_seller_weekly_commission", {
      _order_id: o.id, _seller_id: sellerId, _sale_cents: Math.max(0, Math.round(o.itemCents)),
    });
    if (error) throw new Error(`Commission allocation failed: ${error.message}`);
    const row = Array.isArray(data) ? data[0] : data;
    if (tiers && !(Number.isFinite(Number(row?.commission_cents)) && row?.commission_cents != null && Number.isFinite(Number(row?.rate_bps)) && row?.rate_bps != null)) throw new Error("Commission allocation failed: no selling fee returned");
    let commission = Number(row?.commission_cents ?? 0);
    const standardCommission = commission;
    // New-seller promotion (owner-approved Nov 30, 2026): idempotent per order, capped and time-boxed in the DB.
    if (process.env.INTRO_PROMO_RELEASED === "true") {
      // Under the tiers a seller in the promotion pays whichever valid rate is lower. When the seller's own rate is
      // already as low as the promotional one, the promotion is not drawn on, so its allowance is kept for sales it helps.
      let usePromo = true;
      if (tiers) {
        const offered = await admin.rpc("intro_promo_rate_bps", { _seller_id: sellerId });
        if (offered.error) { console.error("intro promo rate unreadable; seller's own rate kept", offered.error.message); usePromo = false; }
        else usePromo = offered.data != null && Number(offered.data) < Number(row.rate_bps);
      }
      if (usePromo) {
        const promo = await admin.rpc("apply_intro_promo_commission", {
          _order_id: o.id, _seller_id: sellerId, _sale_cents: Math.max(0, Math.round(o.itemCents)), _standard_commission_cents: commission,
        });
        if (promo.error) console.error("intro promo commission failed; standard commission kept", promo.error.message);
        else if (promo.data != null) commission = tiers ? Math.min(commission, Number(promo.data)) : Number(promo.data);
      }
    }
    if (rateSnapshots && tiers) {
      let rate = Number(row.rate_bps) / 10_000;
      if (commission < standardCommission) {
        // A promotion can cover only part of the sale. Use its retained allocation, never reverse-engineer a
        // percentage from rounded cents (one cent on a tiny item is not its contractual fee rate).
        const usage = await admin.from("promotion_order_usage").select("sale_cents,promo_cents,promotion_enrollments(rate_bps)").eq("order_id", o.id).eq("seller_id", sellerId).maybeSingle();
        const u = usage.data;
        const enrollment = Array.isArray(u?.promotion_enrollments) ? u.promotion_enrollments[0] : u?.promotion_enrollments;
        const sale = Number(u?.sale_cents), promotional = Number(u?.promo_cents), promoRate = Number(enrollment?.rate_bps);
        if (usage.error || !u || !enrollment || !Number.isFinite(sale) || sale <= 0 || !Number.isFinite(promotional) || promotional < 0 || promotional > sale || !Number.isFinite(promoRate)) throw new Error("The recorded promotional fee rate could not be read. Please retry.");
        rate = (promotional * promoRate + (sale - promotional) * Number(row.rate_bps)) / sale / 10_000;
      }
      rateSnapshots.set(o.id, rate);
    }
    out.set(o.id, commission);
  }
  return out;
}
