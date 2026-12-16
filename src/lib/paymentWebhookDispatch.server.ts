/**
 * What happens after a payment notice has been verified. Shared by the managed address (real payments) and the
 * test address (the Owner's account in test mode), so both follow the same steps and neither can skip one.
 */
import type Stripe from "stripe";
import { paymentState } from "./paymentConfirmation";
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
  // PB Bazaar retail orders (test mode only) settle through their own isolated tables.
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
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object;
    if (paymentState(session.payment_status) === "pending") return Response.json({ received: true, pending: true });
    const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    if (intentId) {
      try {
        const { createStripeClient } = await import("./paymentClients.server");
        const intent = await createStripeClient(environment).paymentIntents.retrieve(intentId);
        if (intent.livemode !== (environment === "live")) return Response.json({ received: true, ignored: "environment mismatch" });
        if (intent.status !== "succeeded") return Response.json({ received: true, pending: true });
        const { processStripeEvent } = await import("./stripeWebhook.server");
        return processStripeEvent({ ...event, type: "payment_intent.succeeded", data: { object: intent } } as Stripe.Event);
      } catch { return new Response("Payment reconciliation failed", { status: 500 }); }
    }
  }
  const { processStripeEvent } = await import("./stripeWebhook.server");
  return processStripeEvent(event);
}
