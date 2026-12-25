/**
 * PB Bazaar after the sale — server only. An order is a test order or a real one for life, and its money is returned
 * only through that same payment account, from that account's own address (real: the published site).
 * Staff refunds, cancelling before anything is sent, and shipped / delivered records. Amounts are reserved in the
 * database first, money moves at the provider second, and only a provider-confirmed refund is recorded as returned.
 * Nothing here contacts a supplier.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createStripeClient, getStripeErrorMessage } from "@/lib/paymentClients.server";
import { BAZAAR_REFUND_WRONG_ADDRESS } from "@/lib/bazaarCheckout";

type Result = { error: string | null; refundedCents?: number };
const MESSAGES: Array<[RegExp, string]> = [
  [/REFUND_IN_PROGRESS/, "Another refund is still being confirmed. Retry that refund first."],
  [/STAFF_ONLY/, "Admins only."],
  [/ORDER_NOT_FOUND/, "Order not found."],
  [/ORDER_NOT_PAID|PAYMENT_NOT_VERIFIED/, "This order has no confirmed payment to return."],
  [/OVER_REFUND/, "That is more than the buyer paid (counting refunds already made or in progress)."],
  [/CANCEL_NEEDS_FULL_REFUND/, "Cancelling an order returns everything that is left of the payment."],
  [/CANNOT_CANCEL/, "This order can no longer be cancelled. Use a refund instead."],
  [/REASON_REQUIRED/, "Enter a reason."],
  [/NOT_APPROVED/, "Approve the order for fulfillment before marking it shipped."],
  [/NOT_SHIPPED/, "Only a shipped order can be marked delivered."],
];
const say = (m: string | undefined, fallback: string) => MESSAGES.find(([r]) => r.test(m ?? ""))?.[1] ?? fallback;
const rpc = (fn: string, args: Record<string, unknown>) => (supabaseAdmin.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, args);

export async function refundBazaarOrder(input: { orderId: string; staffId: string; amountCents: number | null; reason: string; cancelOrder: boolean }): Promise<Result> {
  // The payment account is the order's own. It is confirmed before anything is reserved, so a refund started from the
  // wrong address (a real order opened in the preview, or the reverse) changes nothing at all.
  const { data: found } = await supabaseAdmin.from("bazaar_orders").select("environment").eq("id", input.orderId).maybeSingle();
  if (!found) return { error: "Order not found." };
  if (found.environment !== "sandbox" && found.environment !== "live") return { error: "This order's payment could not be identified. Nothing was changed." };
  let stripe: ReturnType<typeof createStripeClient>;
  try { stripe = createStripeClient(found.environment); }
  catch { return { error: BAZAAR_REFUND_WRONG_ADDRESS }; }
  let amount = input.amountCents;
  if (amount === null) {
    const [{ data: priv }, { data: prior }] = await Promise.all([
      supabaseAdmin.from("bazaar_order_private_details").select("verified_amount_cents").eq("order_id", input.orderId).maybeSingle(),
      supabaseAdmin.from("bazaar_order_refunds").select("amount_cents,state").eq("order_id", input.orderId),
    ]);
    const pending = (prior ?? []).find((r) => r.state === "requested");
    const used = (prior ?? []).filter((r) => r.state !== "failed").reduce((s, r) => s + r.amount_cents, 0);
    amount = pending?.amount_cents ?? (priv?.verified_amount_cents ?? 0) - used;
    if (amount <= 0) return { error: "Nothing is left to return on this order." };
  }
  const begun = await rpc("bazaar_refund_begin", { _order_id: input.orderId, _amount_cents: amount, _reason: input.reason, _staff: input.staffId, _cancel_order: input.cancelOrder });
  if (begun.error) return { error: say(begun.error.message, "Couldn't start the refund.") };
  const { refund_id: refundId, payment_intent: paymentIntent, amount_cents: reservedAmount } = begun.data as { refund_id: string; payment_intent: string; amount_cents: number };
  amount = reservedAmount;
  try {
    const refund = await stripe.refunds.create({ payment_intent: paymentIntent, amount, metadata: { bazaar_order_id: input.orderId, bazaar_refund_id: refundId } }, { idempotencyKey: `bazaar-refund:${refundId}` });
    if (refund.status === "failed" || refund.status === "canceled") {
      await rpc("bazaar_refund_failed", { _refund_id: refundId, _message: `refund ${refund.status}` });
      return { error: "The payment provider did not complete the refund. Nothing was recorded as returned." };
    }
    if (refund.status !== "succeeded") return { error: "The refund is still being confirmed by the payment provider. Retry this same refund; no second payment will be returned." };
    const done = await rpc("bazaar_refund_confirm", { _refund_id: refundId, _stripe_refund_id: refund.id });
    if (done.error) return { error: "The money was returned, but the record could not be saved. Try again: the buyer will not be refunded twice." };
    return { error: null, refundedCents: amount };
  } catch (e) {
    console.error("[bazaar-refund]", getStripeErrorMessage(e));
    // A connection failure is not proof that Stripe refused the refund. Keep the reservation and reuse its key.
    return { error: "The provider reply was not confirmed. Retry this same refund; its amount stays reserved and nothing is shown as returned yet." };
  }
}

export async function markBazaarShipped(orderId: string, staffId: string, carrier: string, tracking: string): Promise<Result> {
  const r = await rpc("bazaar_mark_shipped", { _order_id: orderId, _staff: staffId, _carrier: carrier, _tracking: tracking });
  return { error: r.error ? say(r.error.message, "Couldn't save the shipment.") : null };
}

export async function markBazaarDelivered(orderId: string, staffId: string): Promise<Result> {
  const r = await rpc("bazaar_mark_delivered", { _order_id: orderId, _staff: staffId });
  return { error: r.error ? say(r.error.message, "Couldn't save the delivery.") : null };
}
