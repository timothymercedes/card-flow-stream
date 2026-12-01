import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe TEST-mode seller account updates. Verified with the test signing secret,
 * accepts test events only, and writes only to the test seller table.
 */
export const Route = createFileRoute("/api/public/stripe/test-webhook")({
  server: { handlers: { POST: async ({ request }) => {
    const signature = request.headers.get("stripe-signature");
    const secret = process.env["STRIPE_TEST_WEBHOOK_SECRET"];
    if (!signature || !secret) return new Response("Missing signature or configuration", { status: 400 });
    let event;
    let stripe;
    try {
      const { getTestStripe } = await import("@/lib/stripe.server");
      stripe = getTestStripe();
      event = await stripe.webhooks.constructEventAsync(await request.text(), signature, secret);
    } catch { return new Response("Invalid webhook", { status: 400 }); }
    if (!event || typeof event !== "object") return new Response("Invalid webhook", { status: 400 });
    // A live event signed for this address is never applied to anything.
    if (event.livemode !== false) return Response.json({ received: true, ignored: "not a test event" });
    if (event.type !== "account.updated" && event.type !== "capability.updated") return Response.json({ received: true, ignored: event.type });
    try {
      const object = event.data.object as { id?: string; account?: string | { id: string } };
      const accountId = event.type === "account.updated" ? object.id
        : typeof object.account === "string" ? object.account : object.account?.id;
      if (!accountId || !/^acct_[A-Za-z0-9]+$/.test(accountId)) return Response.json({ received: true, ignored: "no account" });
      // Read the current state from Stripe so late or repeated deliveries cannot roll a seller back.
      const account = await stripe.accounts.retrieve(accountId);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { saveConnectSnapshot } = await import("@/lib/connectStatus");
      const saved = await saveConnectSnapshot(supabaseAdmin as never, "test", account as never);
      return Response.json({ received: true, synced: saved !== null });
    } catch (e) {
      console.error("test seller account sync failed", (e as Error).message);
      return new Response("Seller sync failed; retry required", { status: 500 });
    }
  } } },
});
