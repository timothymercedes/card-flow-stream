import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/payments/webhook")({
  server: { handlers: { POST: async ({ request }) => {
    const environment = new URL(request.url).searchParams.get("env");
    if (environment !== "sandbox" && environment !== "live") return new Response("Invalid environment", { status: 400 });
    let event;
    try {
      const { verifyManagedStripeEvent } = await import("@/lib/paymentClients.server");
      event = await verifyManagedStripeEvent(request, environment);
    } catch { return new Response("Invalid signature", { status: 400 }); }
    // Test checkout now runs in the Owner's own account in test mode and reports to /api/public/stripe/test-webhook.
    // Notices from the earlier built-in test account are genuine but describe records this app no longer reads:
    // they are acknowledged and applied to nothing, and that account's history is left as it is.
    if (environment === "sandbox") return Response.json({ received: true, ignored: "earlier test account" });
    const { dispatchPaymentEvent } = await import("@/lib/paymentWebhookDispatch.server");
    return dispatchPaymentEvent(event, environment);
  } } },
});
