import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe TEST-mode notices from the Owner's own account: seller account updates and test checkout payments.
 * Verified with one of two test signing secrets (payments on the Owner's account, or seller accounts; see
 * testWebhookSource.ts), accepts test events only and only from the destination its secret proves, writes seller
 * updates only to the test seller table, and hands payments to the same steps as real ones with the environment fixed to test.
 */
export const Route = createFileRoute("/api/public/stripe/test-webhook")({
  server: { handlers: { POST: async ({ request }) => {
    const signature = request.headers.get("stripe-signature");
    const { configuredTestSecrets, decideTestNotice } = await import("@/lib/testWebhookSource");
    // Two destinations, two signing secrets: payments on the Owner's account, and seller accounts.
    const secrets = configuredTestSecrets(process.env);
    if (!signature || secrets.length === 0) return new Response("Missing signature or configuration", { status: 400 });
    const raw = await request.text();
    let event;
    let source;
    let stripe;
    try {
      const { getTestStripe } = await import("@/lib/paymentClients.server");
      stripe = getTestStripe();
      // The signature also carries the send time; a copy replayed more than five minutes later fails here.
      for (const candidate of secrets) {
        try { event = await stripe.webhooks.constructEventAsync(raw, signature, candidate.secret); source = candidate.source; break; }
        catch { /* try the other destination's secret */ }
      }
    } catch { return new Response("Invalid webhook", { status: 400 }); }
    if (!event || !source || typeof event !== "object") return new Response("Invalid webhook", { status: 400 });
    // A live event signed for this address is never applied to anything.
    if (event.livemode !== false) return Response.json({ received: true, ignored: "not a test event" });
    // The secret proves which destination sent it; the notice must be one that destination can send.
    const decision = decideTestNotice(source, event as { type: string; account?: string | null });
    if (decision.action === "refuse") return new Response("Event source does not match its signing secret", { status: 400 });
    if (decision.action === "ignore") return Response.json({ received: true, ignored: decision.reason });
    if (decision.action === "payment") {
      const { dispatchPaymentEvent } = await import("@/lib/paymentWebhookDispatch.server");
      return dispatchPaymentEvent(event, "sandbox");
    }
    if (decision.action === "payout") {
      // Test bank payouts for withdrawals: only on isolated test records, read back from the provider before anything is applied.
      try {
        const { applyPayoutNotice, senderHere } = await import("@/lib/withdrawalSender.server");
        const deps = await senderHere(`notice:${event.id}`);
        if (!deps || deps.mode !== "test") return Response.json({ received: true, ignored: "withdrawal sending is off" });
        return Response.json({ received: true, withdrawal: (await applyPayoutNotice(event as never, deps)).outcome ?? null });
      } catch (e) { console.error("test withdrawal notice failed", (e as Error).message); return new Response("Withdrawal notice failed; retry required", { status: 500 }); }
    }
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
      try { const pc = await import("@/lib/payoutControl.server"); const deps = await pc.controlHere(); if (deps?.mode === "test") await pc.observeAndCorrectById(deps, accountId, "notice", await pc.payoutControlEnforcedHere()); }
      catch (e) { console.error("payout control observation failed", (e as Error).message); }
      return Response.json({ received: true, synced: saved !== null });
    } catch (e) {
      console.error("test seller account sync failed", (e as Error).message);
      return new Response("Seller sync failed; retry required", { status: 500 });
    }
  } } },
});
