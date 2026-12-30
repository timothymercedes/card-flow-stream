import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getStripe } from "@/lib/paymentClients.server";
import { cancellationPaymentProblem, refundConfirmed } from "@/lib/paymentConfirmation";
import { describeCaseOutcome } from "@/lib/refundRouting";
import { dispatchRefund, type DispatchStripe } from "@/lib/refundDispatch.server";
import { databaseRefundCaseStore, supabaseRefundCaseDb } from "@/lib/refundCaseStore.server";
import { recordOrderRefunded, refundOrderShare, type OrderRefundStripe } from "@/lib/orderRefund.server";
import { OWN_PURCHASE_REFUSAL, isOwnPurchase } from "@/lib/staffConflict";
import { assertStaffCodeUnlocked } from "@/lib/staffCode.server";

/**
 * Owner and Admin decide a refund only as staff: with their personal access code entered, and never on an order they
 * bought. A seller or host acting on their own sale does not pass through here.
 */
async function assertStaffMayDecideRefund(db: unknown, userId: string, buyerId: string | null | undefined) {
  if (isOwnPurchase(userId, buyerId)) throw new Error(OWN_PURCHASE_REFUSAL);
  await assertStaffCodeUnlocked(db);
}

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
  const problem = cancellationPaymentProblem(current);
  if (problem) throw new Error(problem);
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
  // One payment can cover several orders: return this order's own share only, never its siblings' money.
  const share = await refundOrderShare(stripe as unknown as OrderRefundStripe, supabaseAdmin as any, { id: order.id }, pi, reason);
  if (share) {
    await markOrderRefunded(order, pi, share.refundId);
    return "refunded";
  }
  // The seller's share and PullBid Live's kept amount are taken back only when the payment actually sent a share to a
  // seller. Test payments send none, and asking the provider to take back a share that never moved refuses the refund.
  const routedToSeller = Boolean((await stripe.paymentIntents.retrieve(pi)).transfer_data?.destination);
  const refund = await stripe.refunds.create(
    {
      payment_intent: pi,
      ...(routedToSeller ? { reverse_transfer: true, refund_application_fee: true } : {}),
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

/** Marks the order refunded once, with its tax and commission entries and the buyer/seller notices. Only after Stripe confirmed. */
async function markOrderRefunded(order: any, pi: string, refundId: string): Promise<void> {
  await recordOrderRefunded(supabaseAdmin as any, order, pi, refundId, "app");
}

export const cancelOrderAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => CancelOrderInput.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id,title,buyer_id,seller_id,stream_id,status,payment_status,stripe_payment_intent_id,amount,shipping_amount,tax_cents,commission_amount,company_retail")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) throw new Error("Order not found");

    const staff = await isAdminOrOwner(userId);
    // The seller, or the host of the show, acts on their own sale. Anyone else needs the staff right.
    let ownSale = (order as any).seller_id === userId;
    if (!ownSale && (order as any).stream_id) {
      const { data: stream } = await supabaseAdmin
        .from("live_streams")
        .select("seller_id")
        .eq("id", (order as any).stream_id)
        .maybeSingle();
      ownSale = (stream as any)?.seller_id === userId;
    }
    if (!ownSale && !staff) throw new Error("Only the seller, host, admin, or owner can cancel this order");
    if (!ownSale) await assertStaffMayDecideRefund(context.supabase, userId, (order as any).buyer_id);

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
      .select("id,title,buyer_id,seller_id,stream_id,payment_status,stripe_payment_intent_id,amount,shipping_amount,tax_cents,commission_amount,company_retail")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) throw new Error("Order not found");

    const staff = await isAdminOrOwner(userId);
    const isSeller = (order as any).seller_id === userId;
    if (!staff && !isSeller) throw new Error("Only the seller, admin, or owner can refund this order");
    if (!isSeller) await assertStaffMayDecideRefund(context.supabase, userId, (order as any).buyer_id);

    // Already refunded: say so again, but never tell the buyer a second time.
    if ((order as any).payment_status === "refunded") return { refunded: true };
    let status: string;
    try {
      status = await refundOrderIfPaid(order, data.reason);
    } catch (e: any) {
      return { refunded: false, reason: e?.message ?? "Refund failed" };
    }
    if (status !== "refunded") {
      return { refunded: false, reason: "This order has no successful payment to refund" };
    }

    return { refunded: true };

  });
