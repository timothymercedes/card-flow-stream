import type Stripe from "stripe";
import { isMissingRpc as isMissingDisputeRpc } from "./disputeWorkflow";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { checkOrderPaymentSettled, splitByPaidInventory } from "@/lib/orderSettlement";
import { getStripe } from "@/lib/paymentClients.server";
import { saveConnectSnapshot } from "@/lib/connectStatus";
import { teamTestBackend } from "@/lib/teamTestEnvironment";
import { applyRefundNotice, type OrderRefundStripe } from "@/lib/orderRefund.server";
import { confirmRecoveryRefund, lateRecoveryReleased, recoverPayment, type RecoveryKind, type RecoveryRefund } from "@/lib/paymentRecovery.server";

/**
 * Late payment protection: refunds a payment that has no valid order to pay for and keeps a permanent case.
 * Only reached when LATE_PAYMENT_RECOVERY_RELEASED is "true"; never throws, so the notice is always answered.
 */
async function recoverUnplaceablePayment(pi: any, kind: RecoveryKind, detail: Record<string, unknown>): Promise<string> {
  const toRefund = (r: { id: string; status: string | null; amount: number }): RecoveryRefund => ({ id: r.id, status: r.status, amount: r.amount });
  try {
    const out = await recoverPayment(
      { rpc: (fn, args) => (supabaseAdmin as any).rpc(fn, args) },
      {
        createRefund: async (params, idempotencyKey) => toRefund(await getStripe().refunds.create(params as any, { idempotencyKey })),
        listRefunds: async (paymentIntentId) => (await getStripe().refunds.list({ payment_intent: paymentIntentId, limit: 20 })).data.map(toRefund),
      },
      {
        id: pi.id, amount: Number(pi.amount_received ?? pi.amount ?? 0), livemode: pi.livemode === true,
        metadata: pi.metadata ?? {}, hasSellerTransfer: !!pi.transfer_data?.destination,
      },
      kind, detail,
    );
    if (!out.recorded) console.error("payment recovery ran without a stored case (case tables not installed)", pi.id, out.status);
    return out.status;
  } catch (e) {
    console.error("payment recovery failed; payment needs manual review", pi.id, e);
    return "failed";
  }
}

/** Preserve the existing oversell protection for both legacy and atomic fulfillment. */
async function idsPassingPaidInventory(pi: any, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return ids;
  const { data: settling } = await supabaseAdmin
    .from("orders").select("id, listing_id, quantity").in("id", ids);
  const listingIds = Array.from(new Set(((settling ?? []) as any[]).map((o) => o.listing_id).filter(Boolean)));
  const listingQty: Record<string, number> = {};
  const otherPaid: Record<string, number> = {};
  if (listingIds.length > 0) {
    const { data: ls } = await supabaseAdmin.from("listings").select("id, quantity").in("id", listingIds);
    for (const l of (ls ?? []) as any[]) listingQty[l.id] = Number(l.quantity) || 1;
    const { data: paidRows } = await supabaseAdmin.from("orders")
      .select("listing_id, quantity").in("listing_id", listingIds).eq("payment_status", "paid").not("id", "in", `(${ids.join(",")})`);
    for (const r of (paidRows ?? []) as any[]) otherPaid[r.listing_id] = (otherPaid[r.listing_id] ?? 0) + (Number(r.quantity) || 1);
  }
  const split = splitByPaidInventory((settling ?? []) as any[], listingQty, otherPaid);
  if (split.reject.length === 0) return ids;
  // Refund the whole intent once (idempotent) and leave every order in it unpaid.
  try {
    const refund = await getStripe().refunds.create(
      { payment_intent: pi.id, ...((pi as { transfer_data?: { destination?: unknown } | null }).transfer_data?.destination ? { reverse_transfer: true, refund_application_fee: true } : {}), reason: "requested_by_customer",
        metadata: { reason: "inventory_sold_after_reservation_expired", order_ids: ids.join(",") } },
      { idempotencyKey: `refund:late-inventory:${pi.id}` },
    );
    // Only tell the buyer they were refunded once Stripe confirms it.
    if (refund.status !== "succeeded") throw new Error(`refund ${refund.status ?? "unconfirmed"}`);
    await supabaseAdmin.from("orders")
      .update({ payment_status: "refunded", refunded_at: new Date().toISOString() } as any)
      .in("id", ids).neq("payment_status", "paid");
    const buyer = pi.metadata?.buyer_id;
    if (buyer) await supabaseAdmin.from("notifications").insert({
      user_id: buyer, type: "payment", link: "/orders",
      body: "Your payment arrived after the 24-hour reservation ended and the item had already sold. You have been fully refunded.",
    });
  } catch (e) {
    console.error("late-payment refund failed; orders left unpaid for manual review", pi.id, e);
  }
  return [];
}

export async function processStripeEvent(event: Stripe.Event): Promise<Response> {
        // Also protect the retained legacy signed endpoint, not just managed webhooks.
        // The only exception is the separate team test copy, which has its own backend and no real-money credential.
        if (event.livemode !== true && !teamTestBackend(process.env)) return Response.json({ received: true, test: true });
        // Bank payouts on a seller's account (withdrawals). Applied by their own database step, which dedupes each notice
        // in the same transaction, so a failure here is retried by the provider instead of being marked handled.
        if (event.type.startsWith("payout.") && (event as { account?: string | null }).account) {
          try {
            const { applyPayoutNotice, senderHere } = await import("./withdrawalSender.server");
            const deps = await senderHere(`notice:${event.id}`);
            if (!deps) return Response.json({ received: true, ignored: "withdrawal sending is off" });
            return Response.json({ received: true, withdrawal: (await applyPayoutNotice(event as never, deps)).outcome ?? null });
          } catch (e) { console.error("withdrawal notice failed", (e as Error).message); return new Response("Withdrawal notice failed; retry required", { status: 500 }); }
        }
        // Marketplace payment + required accounting + completion marker commit
        // together. Route before the legacy event guard so partially fulfilled
        // older deliveries can recover even when their marker already exists.
        if (event.type === "payment_intent.succeeded") {
          const pi = event.data.object;
          const md = pi.metadata;
          const ids = (md["order_ids"] || md["order_id"] || "").split(",").filter(Boolean);
          // International orders retain the app's existing per-order allocation
          // and fulfillment path; the verified atomic fixture covers domestic orders.
          if (ids.length > 0 && !md["kind"] && !md["tip_id"] && !md["promotion_id"] && Number(md["intl_fee_cents"] || 0) === 0) {
            const { data: orders, error: readError } = await supabaseAdmin
              .from("orders").select("id,stream_id").in("id", ids);
            if (!readError && orders && orders.length !== ids.length && lateRecoveryReleased()) {
              // The buyer paid for an order that no longer exists (its hold was released): refund, do not just refuse.
              const found = new Set(orders.map((o) => o.id));
              const recovery = await recoverUnplaceablePayment(pi, "order_missing", { order_ids: ids, missing_order_ids: ids.filter((i) => !found.has(i)) });
              return Response.json({ received: true, recovery });
            }
            if (readError || orders?.length !== ids.length) return new Response("Payment order lookup failed", { status: 500 });
            if (orders.every(order => order.stream_id === null)) {
              // Keep the newer paid-inventory/late-reservation safeguard in
              // this path too; atomic accounting must never bypass it.
              const eligibleIds = await idsPassingPaidInventory(pi, ids);
              if (eligibleIds.length === 0) return Response.json({ received: true });
              const { data, error } = await (supabaseAdmin as any).rpc("fulfill_marketplace_payment_atomic", {
                _event_id: event.id, _event_type: event.type, _pi: pi.id,
                _charge: typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id ?? "",
                _order_ids: eligibleIds, _buyer: md["buyer_id"] ?? "", _seller: md["seller_id"] ?? "",
                _amount_cents: pi.amount, _intl_fee_cents: Number(md["intl_fee_cents"] || 0),
              });
              if (error) {
                console.error("Marketplace atomic accounting failed:", error.code, error.message);
                return new Response("Payment accounting failed; retry required", { status: 500 });
              }
              const duplicate = data && typeof data === "object" && !Array.isArray(data) && data["duplicate"] === true;
              // Shipping the buyer paid goes on the shipping ledger; a repeat of the same notice writes nothing twice.
              await (await import("./shippingLedger.server")).recordBuyerShippingPaid(supabaseAdmin, eligibleIds, event.livemode === true ? "production" : "test", pi.id);
              // A paid accepted offer sells one unit: the remaining units of a multi-quantity listing go back on sale.
              await (await import("./acceptedOfferRestock.server")).reopenListingsAfterOfferSale(supabaseAdmin, eligibleIds);
              if (!duplicate) await (await import("./orderReceipts.server")).sendMarketplaceReceipts(eligibleIds);
              return Response.json(duplicate ? { received: true, duplicate: true } : { received: true });
            }
          }
        }
        // Idempotency guard: if we've already handled this Stripe event, ack and skip.
        // PK conflict on (provider, event_id) means this is a Stripe retry.
        {
          const { error: dupErr } = await supabaseAdmin
            .from("processed_webhook_events")
            .insert({ provider: "stripe", event_id: event.id, event_type: event.type });
          if (dupErr) {
            // Code 23505 = unique_violation — already processed.
            if ((dupErr as any).code === "23505") {
              return new Response(JSON.stringify({ received: true, duplicate: true }), {
                status: 200, headers: { "Content-Type": "application/json" },
              });
            }
            console.error("processed_webhook_events insert failed:", dupErr);
            // Fall through — better to risk a duplicate than drop the event entirely.
          }
        }

        try {
          switch (event.type) {
            case "account.updated": {
              // Live events only reach this point; the live table and the seller's profile status move together.
              await saveConnectSnapshot(supabaseAdmin as any, "live", event.data.object as any);
              // Payout control: record what the provider reports now, so a schedule that drifts raises an alert at once.
              try { const pc = await import("./payoutControl.server"); const deps = await pc.controlHere(); if (deps?.mode === "live") await pc.observeAndCorrectById(deps, (event.data.object as any).id, "notice", await pc.payoutControlEnforcedHere()); }
              catch (e) { console.error("payout control observation failed", (e as Error).message); }
              break;
            }
            case "payment_intent.canceled": {
              await (await import("./liveSmartCheckout.server")).applyHoldCanceledNotice(event.data.object);
              break;
            }
            case "payment_intent.succeeded": {
              const pi: any = event.data.object;
              if (pi.metadata?.kind === "live_smart_checkout") {
                // Live Smart Checkout capture: its own verified, repeat-safe settlement. A failure is retried by the provider.
                try { await (await import("./liveSmartCheckout.server")).applyCaptureNotice(pi, event.id); }
                catch (e) {
                  console.error("live checkout capture notice failed", (e as Error).message);
                  await supabaseAdmin.from("processed_webhook_events").delete().eq("provider", "stripe").eq("event_id", event.id);
                  return new Response("Capture settlement failed; retry required", { status: 500 });
                }
                break;
              }
              const orderId = pi.metadata?.order_id;
              const orderIdsStr = pi.metadata?.order_ids as string | undefined;
              const tipId = pi.metadata?.tip_id;
              const promotionId = pi.metadata?.promotion_id;
              const chargeId = pi.latest_charge as string | undefined;
              if (tipId) {
                const { data: tipRow } = await supabaseAdmin
                  .from("stream_tips")
                  .update({ status: "paid", paid_at: new Date().toISOString() })
                  .eq("id", tipId)
                  .select("stream_id, seller_id, buyer_username, amount, message")
                  .maybeSingle();
                if (tipRow) {
                  const t: any = tipRow;
                  await supabaseAdmin.from("chat_messages").insert({
                    stream_id: t.stream_id,
                    username: "system",
                    content: `💸 ${t.buyer_username} sent a $${Number(t.amount).toFixed(2)} shoutout${t.message ? ` — "${t.message}"` : ""}`,
                    is_system: true,
                  });
                  await supabaseAdmin.from("notifications").insert({
                    user_id: t.seller_id,
                    type: "tip",
                    body: `💸 ${t.buyer_username} sent you a $${Number(t.amount).toFixed(2)} shoutout`,
                    link: `/live/${t.stream_id}`,
                  });
                }
              }
              if (promotionId) {
                const nowIso = new Date().toISOString();
                const durationSeconds = Number(pi.metadata?.duration_seconds || 0);
                const promoEndsAt = durationSeconds > 0
                  ? new Date(Date.now() + durationSeconds * 1000).toISOString()
                  : null;
                const { data: promo } = await supabaseAdmin
                  .from("stream_promotions")
                  .update({ status: "paid", paid_at: nowIso, promotion_ends_at: promoEndsAt })
                  .eq("id", promotionId)
                  .select("stream_id, promoter_id, promoter_username, amount, message, duration_seconds")
                  .maybeSingle();
                if (promo) {
                  const p: any = promo;
                  // Increment stream score, total, extend active_until
                  const { data: streamRow } = await supabaseAdmin
                    .from("live_streams")
                    .select("promotion_score, total_promoted_amount, promotion_active_until, seller_id, title")
                    .eq("id", p.stream_id)
                    .maybeSingle();
                  if (streamRow) {
                    const sr: any = streamRow;
                    const dur = Number(p.duration_seconds || durationSeconds || 0);
                    const currentEnd = sr.promotion_active_until ? new Date(sr.promotion_active_until).getTime() : 0;
                    const base = Math.max(currentEnd, Date.now());
                    const newActiveUntil = dur > 0 ? new Date(base + dur * 1000).toISOString() : sr.promotion_active_until;
                    await supabaseAdmin
                      .from("live_streams")
                      .update({
                        promotion_score: Number(sr.promotion_score || 0) + Number(p.amount),
                        total_promoted_amount: Number(sr.total_promoted_amount || 0) + Number(p.amount),
                        last_promoted_at: nowIso,
                        promotion_active_until: newActiveUntil,
                      })
                      .eq("id", p.stream_id);
                    await supabaseAdmin.from("chat_messages").insert({
                      stream_id: p.stream_id,
                      username: "system",
                      content: `🔥 ${p.promoter_username} promoted this live for $${Number(p.amount).toFixed(2)}${p.message ? ` — "${p.message}"` : ""}`,
                      is_system: true,
                    });
                    await supabaseAdmin.from("notifications").insert({
                      user_id: sr.seller_id,
                      type: "tip",
                      body: `🔥 ${p.promoter_username} promoted "${sr.title}" for $${Number(p.amount).toFixed(2)}`,
                      link: `/live/${p.stream_id}`,
                    });
                  }
                }
              }
              const requestedIds = (orderIdsStr ? orderIdsStr.split(",").filter(Boolean) : (orderId ? [orderId] : []));
              let ids: string[] = [];
              if (requestedIds.length > 0) {
                // Verify the intent is bound to these orders and the amount matches exactly.
                const { data: candidates } = await supabaseAdmin
                  .from("orders")
                  .select("id, buyer_id, payment_status, stripe_payment_intent_id, tax_reconciliation_details")
                  .in("id", requestedIds);
                const verdict = checkOrderPaymentSettled(pi, requestedIds, (candidates ?? []) as any[]);
                if (!verdict.ok) {
                  console.error("payment_intent.succeeded refused for orders", pi.id, verdict.reason);
                  if (lateRecoveryReleased()) {
                    const rows = (candidates ?? []) as Array<{ payment_status: string | null; stripe_payment_intent_id: string | null }>;
                    const paidElsewhere = rows.length === requestedIds.length && rows.every((o) => o.payment_status === "paid" && !!o.stripe_payment_intent_id && o.stripe_payment_intent_id !== pi.id);
                    if (verdict.reason === "orders_not_found") await recoverUnplaceablePayment(pi, "order_missing", { order_ids: requestedIds });
                    else if (paidElsewhere) await recoverUnplaceablePayment(pi, "duplicate_charge", { order_ids: requestedIds });
                  }
                } else {
                  ids = verdict.settleIds;
                }
              }
              if (ids.length > 0) {
                // Revalidate inventory against PAID orders only: a payment that arrives after the
                // 24-hour reservation expired must not oversell an item another buyer already bought.
                ids = await idsPassingPaidInventory(pi, ids);
              }
              if (ids.length > 0) {
                await supabaseAdmin
                  .from("orders")
                  .update({
                    payment_status: "paid",
                    paid_at: new Date().toISOString(),
                    stripe_payment_intent_id: pi.id,
                    stripe_charge_id: chargeId ?? null,
                    tax_reconciliation_status: "matched",
                  })
                  .in("id", ids)
                  .neq("payment_status", "paid");
                await (await import("./orderReceipts.server")).sendMarketplaceReceipts(ids);
                await (await import("./shippingLedger.server")).recordBuyerShippingPaid(supabaseAdmin, ids, event.livemode === true ? "production" : "test", pi.id);
                // Clear any bid blocks once payment recovers
                const { data: paid } = await supabaseAdmin.from("orders").select("buyer_id, stream_id").in("id", ids);
                for (const o of (paid || []) as any[]) {
                  if (o.stream_id) {
                    await supabaseAdmin.from("live_bid_blocks")
                      .delete().eq("stream_id", o.stream_id).eq("user_id", o.buyer_id);
                  }
                }
              }
              // Platform revenue ledger (idempotent on event.id)
              try {
                const md = pi.metadata || {};
                const platformFeeCents = Number(md.platform_fee_cents || 0);
                const commissionCents = Number(md.commission_cents || 0);
                const intlFeeCents = Number(md.intl_fee_cents || 0);
                const tipFeeCents = Number(md.platform_fee_cents && md.kind === "stream_tip" ? md.platform_fee_cents : 0);
                if (md.kind === "stream_tip" && tipFeeCents > 0) {
                  await (supabaseAdmin as any).rpc("log_platform_revenue", {
                    _kind: "tip_fee", _amount_cents: tipFeeCents,
                    _seller_id: md.seller_id || null, _buyer_id: md.buyer_id || null,
                    _stripe_pi: pi.id, _stripe_charge: chargeId || null,
                    _stripe_event: event.id, _meta: { tip_id: md.tip_id || null },
                  });
                } else if (promotionId) {
                  await (supabaseAdmin as any).rpc("log_platform_revenue", {
                    _kind: "promotion", _amount_cents: pi.amount,
                    _buyer_id: md.promoter_id || null,
                    _stripe_pi: pi.id, _stripe_charge: chargeId || null,
                    _stripe_event: event.id, _meta: { promotion_id: promotionId },
                  });
                } else if (ids.length > 0) {
                  const { data: paidOrdersForLedger } = await supabaseAdmin
                    .from("orders")
                    .select("id,seller_id,amount,shipping_amount,processing_fee_cents,company_retail,commission_amount,tax_cents,tax_jurisdiction,tax_provider,tax_country,tax_state")
                    .in("id", ids);
                  // PB Store company retail: the sale is PullBid Live's own revenue; the staff member is attribution only.
                  for (const o of ((paidOrdersForLedger ?? []) as any[]).filter((x) => x.company_retail)) {
                    await (supabaseAdmin as any).rpc("log_platform_revenue", {
                      _kind: "retail_sale", _amount_cents: Math.round(Number(o.amount || 0) * 100), _buyer_id: md.buyer_id || null,
                      _order_id: o.id, _stripe_pi: pi.id, _stripe_charge: chargeId || null, _stripe_event: `marketplace:${pi.id}:retail_sale:${o.id}`,
                      _meta: { division: "pb_hub", posted_by: o.seller_id, shipping_cents: Math.round(Number(o.shipping_amount || 0) * 100), estimated_processing_cents: Number(o.processing_fee_cents || 0) },
                    });
                  }
                  for (const o of ((paidOrdersForLedger ?? []) as any[])) {
                    const orderCommissionCents = Math.round(Number(o.commission_amount || 0) * 100);
                    if (orderCommissionCents <= 0) continue;
                    await (supabaseAdmin as any).rpc("log_platform_revenue", {
                      _kind: "marketplace_commission", _amount_cents: orderCommissionCents,
                      _seller_id: md.seller_id || null, _buyer_id: md.buyer_id || null,
                      _order_id: o.id, _stripe_pi: pi.id, _stripe_charge: chargeId || null,
                      _stripe_event: `${event.id}:commission:${o.id}`, _meta: { order_ids: ids, platform_fee_cents: platformFeeCents, metadata_commission_cents: commissionCents },
                    });
                  }
                  if (intlFeeCents > 0) {
                    await (supabaseAdmin as any).rpc("log_platform_revenue", {
                      _kind: "intl_processing_fee", _amount_cents: intlFeeCents,
                      _seller_id: md.seller_id || null, _buyer_id: md.buyer_id || null,
                      _order_id: ids[0] || null, _stripe_pi: pi.id, _stripe_charge: chargeId || null,
                      _stripe_event: `${event.id}:intl`,
                      _meta: { buyer_country: md.buyer_country, seller_country: md.seller_country },
                    });
                  }
                  for (const o of ((paidOrdersForLedger ?? []) as any[])) {
                    const taxCents = Number(o.tax_cents || 0);
                    if (taxCents <= 0) continue;
                    await (supabaseAdmin as any).rpc("log_platform_revenue", {
                      _kind: "sales_tax_collected", _amount_cents: taxCents,
                      _seller_id: o.company_retail ? null : md.seller_id || null, _buyer_id: md.buyer_id || null,
                      _order_id: o.id, _stripe_pi: pi.id, _stripe_charge: chargeId || null,
                      _stripe_event: `${event.id}:tax:${o.id}`,
                      _meta: { jurisdiction: o.tax_jurisdiction, provider: o.tax_provider, country: o.tax_country, state: o.tax_state },
                    });
                  }
                }
              } catch (e) {
                console.error("platform_revenue log failed", e);
              }
              break;
            }
            case "payment_intent.payment_failed": {
              const pi: any = event.data.object;
              const orderId = pi.metadata?.order_id as string | undefined;
              const orderIdsStr = pi.metadata?.order_ids as string | undefined;
              const ids = (orderIdsStr ? orderIdsStr.split(",").filter(Boolean) : (orderId ? [orderId] : []));
              if (ids.length === 0) break;
              // Phase 3.1: auto-charge failures own their own status (`failed`).
              // The legacy checkout flow uses `awaiting_payment` so the buyer
              // can resume from /orders. Pick the destination status based on
              // the PI kind so the webhook doesn't clobber in-stream state.
              const isAutoCharge = pi.metadata?.kind === "auction_auto_charge";
              const failedStatus = isAutoCharge ? "failed" : "awaiting_payment";
              const { data: orders } = await supabaseAdmin
                .from("orders")
                .select("id, buyer_id, seller_id, stream_id, title, payment_failure_count, payment_status")
                .in("id", ids);
              const nowIso = new Date().toISOString();
              const retryDeadline = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
              for (const o of (orders || []) as any[]) {
                // Don't downgrade an already-failed/paid order.
                if (o.payment_status === "paid") continue;
                await supabaseAdmin.from("orders").update({
                  payment_status: failedStatus,
                  payment_failure_count: (o.payment_failure_count || 0) + 1,
                  payment_failed_at: nowIso,
                  payment_retry_deadline: retryDeadline,
                }).eq("id", o.id);
                await supabaseAdmin.from("notifications").insert([
                  { user_id: o.buyer_id, type: "payment_failed", body: `❌ Payment failed for "${o.title}". Please retry within 24h.`, link: o.stream_id ? `/live/${o.stream_id}` : "/orders" },
                  { user_id: o.seller_id, type: "payment_failed", body: `⚠️ Buyer payment failed for "${o.title}".`, link: "/store" },
                ]);
                if (o.stream_id) {
                  await supabaseAdmin.from("live_bid_blocks").upsert({
                    stream_id: o.stream_id, user_id: o.buyer_id,
                    reason: "payment_failed", expires_at: retryDeadline,
                  }, { onConflict: "stream_id,user_id" });
                }
                // Phase 11: log buyer risk signal (fire-and-forget).
                try {
                  await (supabaseAdmin.rpc as any)("record_buyer_risk_signal", {
                    _user_id: o.buyer_id,
                    _kind: "payment_failed",
                    _ref_table: "orders",
                    _ref_id: o.id,
                    _seller_id: o.seller_id,
                    _metadata: { stripe_pi: pi.id, title: o.title },
                  });
                } catch (e) { console.error("risk signal payment_failed", e); }
              }
              break;
            }
            case "charge.refunded": {
              const charge: any = event.data.object;
              const piId = charge.payment_intent as string | undefined;
              if (piId && lateRecoveryReleased()) {
                // A late-payment refund that was still pending is completed only now, on Stripe's confirmation.
                try {
                  await confirmRecoveryRefund(
                    { rpc: (fn, args) => (supabaseAdmin as any).rpc(fn, args) },
                    { listRefunds: async (id) => (await getStripe().refunds.list({ payment_intent: id, limit: 20 })).data.map((r) => ({ id: r.id, status: r.status, amount: r.amount })) },
                    async (id) => {
                      const { data } = await (supabaseAdmin as any).from("payment_recovery_cases").select("id, amount_cents")
                        .eq("payment_intent_id", id).eq("environment", "live").eq("status", "refund_requested").maybeSingle();
                      return data ? { id: String(data.id), amount_cents: Number(data.amount_cents) } : null;
                    },
                    piId,
                  );
                } catch (e) { console.error("payment recovery confirmation failed", piId, e); }
              }
              // Each order is updated from its own confirmed refunds; siblings paid in the same payment are left alone.
              try {
                await applyRefundNotice(getStripe() as unknown as OrderRefundStripe, supabaseAdmin as any, charge);
              } catch (e) { console.error("refund notice could not be applied", piId, e); throw e; }
              break;
            }
            case "charge.dispute.created":
            case "charge.dispute.updated":
            case "charge.dispute.closed": {
              const d: any = event.data.object;
              const chargeId = d.charge as string | undefined;
              const piId = (d.payment_intent as string | undefined) ?? null;
              const amountCents = Number(d.amount ?? 0);
              const stripeStatus = String(d.status ?? "");
              // Find the linked order (if any) via payment_intent
              let order: any = null;
              if (piId) {
                // A failed read must not look like "no order": the provider retries a failed notice, and a chargeback
                // that is acknowledged without its order would leave the sale unheld and the seller untold.
                const { data: oRows, error: orderReadError } = await supabaseAdmin
                  .from("orders")
                  .select("id, buyer_id, seller_id, title")
                  .eq("stripe_payment_intent_id", piId)
                  .order("created_at", { ascending: true })
                  .limit(1);
                if (orderReadError) throw new Error(`chargeback order lookup failed: ${orderReadError.message}`);
                order = oRows?.[0] ?? null;
              }
              // Map Stripe dispute status -> internal dispute status
              const internalStatus = ["won", "warning_closed", "charge_refunded"].includes(stripeStatus)
                ? "resolved"
                : stripeStatus === "lost"
                  ? "lost"
                  : "investigating";

              // V7: a service-only database function records new chargebacks and syncs
              // Stripe metadata only; it never changes internal decisions, appeals,
              // closure, reopening or payout holds. Replays/out-of-order events are ignored.
              const { error: syncError } = await (supabaseAdmin.rpc as any)("sync_stripe_dispute", {
                p_stripe_dispute_id: d.id,
                p_event_id: event.id,
                p_event_created: new Date(event.created * 1000).toISOString(),
                p_stripe_status: stripeStatus,
                p_charge_id: chargeId ?? null,
                p_amount_cents: amountCents,
                p_order_id: order?.id ?? null,
                p_reason: d.reason ?? null,
              });
              if (syncError && isMissingDisputeRpc(syncError)) {
                // Pre-V7 database only: legacy upsert until the dispute migration is applied.
                const reporterId = order?.buyer_id ?? null;
                const row: any = {
                  stripe_dispute_id: d.id,
                  stripe_charge_id: chargeId ?? null,
                  amount_cents: amountCents,
                  order_id: order?.id ?? null,
                  reporter_id: reporterId,
                  reporter_username: "stripe",
                  reported_user_id: order?.seller_id ?? null,
                  reason: `stripe_chargeback:${d.reason ?? "unknown"}`,
                  description: `Stripe chargeback (${stripeStatus}) for $${(amountCents / 100).toFixed(2)}. Reason: ${d.reason ?? "n/a"}.`,
                  status: internalStatus,
                };
                if (reporterId) {
                  await supabaseAdmin.from("disputes").upsert(row, { onConflict: "stripe_dispute_id" });
                }
              } else if (syncError) {
                console.error("sync_stripe_dispute failed", syncError.message);
              }

              // Sync order payment_status
              if (order) {
                // Won (or withdrawn by the bank): the sale stands again. Holds are released only by the dispute workflow.
                const kept = ["won", "warning_closed"].includes(stripeStatus);
                const { error: orderWriteError } = await supabaseAdmin
                  .from("orders")
                  .update({
                    payment_status: stripeStatus === "lost" ? "chargeback_lost" : kept ? "paid" : "disputed",
                  })
                  .eq("id", order.id)
                  .in("payment_status", kept ? ["disputed"] : ["paid", "disputed", "chargeback_lost"]);
                if (orderWriteError) throw new Error(`chargeback order update failed: ${orderWriteError.message}`);

                if (event.type === "charge.dispute.created") {
                  await supabaseAdmin.from("notifications").insert([
                    { user_id: order.seller_id, type: "dispute", body: `⚠️ Chargeback opened on "${order.title}" ($${(amountCents / 100).toFixed(2)}).`, link: "/disputes" },
                  ]);
                  // Phase 11: chargeback is the strongest buyer-risk signal.
                  try {
                    await (supabaseAdmin.rpc as any)("record_buyer_risk_signal", {
                      _user_id: order.buyer_id,
                      _kind: "chargeback",
                      _ref_table: "orders",
                      _ref_id: order.id,
                      _seller_id: order.seller_id,
                      _metadata: { amount_cents: amountCents, reason: d.reason ?? null },
                    });
                  } catch (e) { console.error("risk signal chargeback", e); }
                }
              }

              // Ledger entry on close
              if (event.type === "charge.dispute.closed" && stripeStatus === "lost") {
                try {
                  await (supabaseAdmin as any).rpc("log_platform_revenue", {
                    _kind: "dispute_loss",
                    _amount_cents: -amountCents,
                    _stripe_pi: piId,
                    _stripe_charge: chargeId ?? null,
                    _stripe_event: event.id,
                    _meta: { stripe_dispute_id: d.id, reason: d.reason },
                  });
                } catch (e) { console.error("dispute revenue log failed", e); }
              }
              break;
            }
            default:
              console.log("Unhandled Stripe event:", event.type);
          }
        } catch (err) {
          console.error("Webhook handler error:", err);
          // A chargeback notice that could not be applied must be retried by the provider, not skipped as "already
          // handled". Its steps are replay-safe (the case is keyed by the provider's dispute id and event time).
          if (event.type.startsWith("charge.dispute.")) {
            await supabaseAdmin.from("processed_webhook_events").delete().eq("provider", "stripe").eq("event_id", event.id);
          }
          return new Response("Handler error", { status: 500 });
        }

        return Response.json({ received: true });
}
