/**
 * What happens after a payment notice has been verified. Shared by the managed address (real payments) and the
 * test address (the Owner's account in test mode), so both follow the same steps and neither can skip one.
 */
import type Stripe from "stripe";
import type { StripeEnv } from "./paymentClients.server";

export async function dispatchPaymentEvent(event: Stripe.Event, environment: StripeEnv): Promise<Response> {
  // The notice must belong to the environment it arrived for; a mismatch is acknowledged and applied to nothing.
  if (event.livemode !== (environment === "live")) return Response.json({ received: true, ignored: "environment mismatch" });
  // Listing boosts: one-time promotion payments, activated only after the payment is verified.
  try {
    const { handleBoostStripeEvent } = await import("./listingBoosts.server");
    const boost = await handleBoostStripeEvent(event as never, environment);
    if (boost) return boost;
  } catch (e) { console.error("boost webhook failed", (e as Error).message); return new Response("Boost processing failed", { status: 500 }); }
  // PB Bazaar retail orders settle through their own tables; a notice is applied only to an order of its own kind (test or real).
  try {
    const { handleBazaarStripeEvent } = await import("./bazaarCheckout.server");
    const bazaar = await handleBazaarStripeEvent(event as never, environment);
    if (bazaar) return bazaar;
  } catch (e) { console.error("bazaar webhook failed", (e as Error).message); return new Response("Bazaar processing failed", { status: 500 }); }
  // Local Pickup checkouts (test mode only) settle through their own isolated records.
  try {
    const { handlePickupStripeEvent } = await import("./pickupCheckout.server");
    const pickup = await handlePickupStripeEvent(event as never, environment);
    if (pickup) return pickup;
  } catch (e) { console.error("pickup webhook failed", (e as Error).message); return new Response("Pickup processing failed", { status: 500 }); }
  // Test payments never change shared production orders or balances; they settle orders only in the separate team test copy.
  if (environment === "sandbox") {
    const { teamTestBackend } = await import("./teamTestEnvironment");
    if (!teamTestBackend(process.env)) return Response.json({ received: true, test: true });
  }
  // Checkout notices (paid at once, delayed payment succeeded, delayed payment failed): the payment itself is read
  // back and decides; see checkoutNoticeStep.
  if (event.type.startsWith("checkout.session.")) {
    try {
      const { checkoutNoticeStep } = await import("./paymentNotices");
      const { createStripeClient } = await import("./paymentClients.server");
      const decided = await checkoutNoticeStep(event.type, event.data.object as never, environment === "live",
        (id) => createStripeClient(environment).paymentIntents.retrieve(id) as never);
      if (decided.step === "pending") return Response.json({ received: true, pending: true });
      if (decided.step === "mismatch") return Response.json({ received: true, ignored: "environment mismatch" });
      if (decided.step === "settle" || decided.step === "fail") {
        const { processStripeEvent } = await import("./stripeWebhook.server");
        const { paymentNoticeKey } = await import("./paymentNotices");
        const type = decided.step === "settle" ? "payment_intent.succeeded" : "payment_intent.payment_failed";
        return processStripeEvent({ ...event, id: paymentNoticeKey(type, decided.intent) ?? event.id, type, data: { object: decided.intent } } as unknown as Stripe.Event);
      }
    } catch { return new Response("Payment reconciliation failed", { status: 500 }); }
  }
  const { processStripeEvent } = await import("./stripeWebhook.server");
  const { paymentNoticeKey } = await import("./paymentNotices");
  const key = paymentNoticeKey(event.type, event.data.object as never);
  return processStripeEvent(key ? ({ ...event, id: key } as Stripe.Event) : event);
}
