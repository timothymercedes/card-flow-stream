import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getStripe } from "@/lib/stripe.server";
import { refundConfirmed } from "@/lib/paymentConfirmation";
import { describeCaseOutcome } from "@/lib/refundRouting";
import { dispatchRefund, type DispatchStripe } from "@/lib/refundDispatch.server";
import { databaseRefundCaseStore, supabaseRefundCaseDb } from "@/lib/refundCaseStore.server";

const CancelOrderInput = z.object({
  orderId: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

async function isAdminOrOwner(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["admin", "owner"]);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/**
 * Refund a paid order via Stripe.
 * - Pulls funds back from the connected seller account (reverse_transfer)
 * - Refunds the platform application fee proportionally
 * - Records refunded_amount + refunded_at on the order row
 * Throws if Stripe rejects the refund, so the cancel flow doesn't mark the
 * order cancelled while leaving the buyer charged.
 */
async function refundOrderIfPaid(order: any, reason?: string): Promise<string> {
  const current = (order.payment_status || "") as string;
  if (current === "refunded") return "refunded";
  if (["chargeback", "chargeback_lost", "disputed"].includes(current)) return current;

  const pi = order.stripe_payment_intent_id as string | undefined;
  if (!pi || current !== "paid") {
    return current === "paid" ? "paid" : "cancelled";
  }

  const stripe = getStripe();
  // Payments paid out to the seller by separate transfers must give the seller's share back
  // first; today's destination charges keep the existing refund call below, unchanged.
  const dispatch = await dispatchRefund({
    stripe: stripe as unknown as DispatchStripe,
    store: databaseRefundCaseStore(supabaseRefundCaseDb(supabaseAdmin as any)),
    order: { id: order.id, seller_id: order.seller_id ?? null },
    paymentIntentId: pi,
    liveSeparateTransfersReleased: process.env["SCT_LIVE_REFUNDS_RELEASED"] === "true",
  });
  if (dispatch.kind === "refused") throw new Error(dispatch.reason);
  if (dispatch.kind === "case") {
    const outcome = describeCaseOutcome(dispatch.refundCase.status);
    if (!outcome.refunded) throw new Error(outcome.reason);
    await markOrderRefunded(order, pi, dispatch.refundCase.refundId ?? `case:${dispatch.refundCase.caseKey}`);
    return "refunded";
  }
  const refund = await stripe.refunds.create(
    {
      payment_intent: pi,
      reverse_transfer: true,
      refund_application_fee: true,
      reason: "requested_by_customer",
      metadata: {
        order_id: order.id,
        cancel_reason: (reason || "order_cancelled").slice(0, 200),
      },
    },
    { idempotencyKey: `refund:${order.id}` },
  );
  // A repeated request returns Stripe's first answer, so read the refund's current state
  // before telling anyone the money is on its way back.
  const confirmed = refundConfirmed(refund.status) ? refund : await stripe.refunds.retrieve(refund.id);
  if (!refundConfirmed(confirmed.status)) {
    throw new Error("Stripe has not confirmed this refund yet. The order was not marked refunded; try again shortly.");
  }

  await markOrderRefunded(order, pi, confirmed.id);
  return "refunded";
}

/** Stamps the order refunded and moves its tax out of "held for tax authorities". Only after Stripe confirmed. */
async function markOrderRefunded(order: any, pi: string, refundId: string): Promise<void> {
  await supabaseAdmin
    .from("orders")
    .update({
      payment_status: "refunded",
      refunded_amount: Number(order.amount || 0) + Number(order.shipping_amount || 0),
      refunded_at: new Date().toISOString(),
      refunded_tax_cents: Number(order.tax_cents || 0),
    })
    .eq("id", order.id);

  // Refunded tax leaves the "held for tax authorities" total. One entry per Stripe refund, even on retries.
  const refundedTaxCents = Number(order.tax_cents || 0);
  if (refundedTaxCents > 0) {
    const { error: taxLedgerError } = await (supabaseAdmin as any).rpc("log_platform_revenue", {
      _kind: "sales_tax_refund",
      _amount_cents: -refundedTaxCents,
      _seller_id: order.seller_id ?? null,
      _buyer_id: order.buyer_id ?? null,
      _order_id: order.id,
      _stripe_pi: pi,
      _stripe_event: `refund:${refundId}:tax:${order.id}`,
      _meta: { stripe_refund_id: refundId },
    });
    if (taxLedgerError) console.error("sales tax refund ledger entry failed", order.id, taxLedgerError.message);
  }
}

export const cancelOrderAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => CancelOrderInput.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id,title,buyer_id,seller_id,stream_id,status,payment_status,stripe_payment_intent_id,amount,shipping_amount,tax_cents")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) throw new Error("Order not found");

    const staff = await isAdminOrOwner(userId);
    let canCancel = staff || (order as any).seller_id === userId;

    if (!canCancel && (order as any).stream_id) {
      const { data: stream } = await supabaseAdmin
        .from("live_streams")
        .select("seller_id")
        .eq("id", (order as any).stream_id)
        .maybeSingle();
      canCancel = (stream as any)?.seller_id === userId;
    }

    if (!canCancel) throw new Error("Only the seller, host, admin, or owner can cancel this order");

    // Refund FIRST. If Stripe rejects, the throw bubbles up and the DB
    // stays untouched — buyer never sees "cancelled" while still charged.
    let paymentStatus: string;
    try {
      paymentStatus = await refundOrderIfPaid(order, data.reason);
    } catch (e: any) {
      throw new Error(`Refund failed: ${e?.message ?? "Stripe error"}`);
    }

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("orders")
      .update({ status: "cancelled", payment_status: paymentStatus })
      .eq("id", data.orderId)
      .select("id,status,payment_status")
      .single();
    if (updateError) throw updateError;

    if ((order as any).stream_id) {
      await supabaseAdmin
        .from("live_bid_blocks")
        .delete()
        .eq("stream_id", (order as any).stream_id)
        .eq("user_id", (order as any).buyer_id);
    }

    if (paymentStatus === "refunded") {
      try {
        await supabaseAdmin.from("notifications").insert({
          user_id: (order as any).buyer_id,
          type: "order",
          body: `Refund issued for "${(order as any).title}". Funds will return to your card in 5–10 business days.`,
          link: "/store",
        } as any);
      } catch {}
    }

    return { order: updated, refunded: paymentStatus === "refunded" };
  });

/**
 * Standalone refund — for cases where the order is already past cancel
 * (e.g. delivered → refund request). Same Stripe-first guarantees.
 */
const RefundOrderInput = z.object({
  orderId: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

export const refundOrderAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => RefundOrderInput.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id,title,buyer_id,seller_id,stream_id,payment_status,stripe_payment_intent_id,amount,shipping_amount,tax_cents")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) throw new Error("Order not found");

    const staff = await isAdminOrOwner(userId);
    const isSeller = (order as any).seller_id === userId;
    if (!staff && !isSeller) throw new Error("Only the seller, admin, or owner can refund this order");

    let status: string;
    try {
      status = await refundOrderIfPaid(order, data.reason);
    } catch (e: any) {
      return { refunded: false, reason: e?.message ?? "Refund failed" };
    }
    if (status !== "refunded") {
      return { refunded: false, reason: "This order has no successful payment to refund" };
    }

    if ((order as any).buyer_id) {
      try {
        await supabaseAdmin.from("notifications").insert({
          user_id: (order as any).buyer_id,
          type: "order",
          body: `Refund issued for "${(order as any).title}". Funds will return to your card in 5–10 business days.`,
          link: "/store",
        } as any);
      } catch {}
    }

    return { refunded: true };

  });
