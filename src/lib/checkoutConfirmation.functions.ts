import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { paymentState } from "./paymentConfirmation";
import { validatePaymentReturnUrl } from "./checkoutReturnOrigin";

export const getCheckoutConfirmation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ sessionId: z.string().regex(/^cs_[a-zA-Z0-9_]+$/), environment: z.enum(["sandbox", "live"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const { createStripeClient, getStripeErrorMessage } = await import("@/lib/stripe.server");
    try {
      // Only look inside the caller's own Stripe customers; never fetch an arbitrary session ID.
      if (!/^[0-9a-f-]{36}$/i.test(context.userId)) return { error: "This payment does not belong to your account." };
      const stripe = createStripeClient(data.environment);
      const customers = await stripe.customers.search({ query: `metadata['userId']:'${context.userId}'`, limit: 10 });
      let session: Awaited<ReturnType<typeof stripe.checkout.sessions.list>>["data"][number] | undefined;
      for (const customer of customers.data) {
        const sessions = await stripe.checkout.sessions.list({ customer: customer.id, limit: 100 });
        session = sessions.data.find((s) => s.id === data.sessionId);
        if (session) break;
      }
      if (!session || (session.metadata?.userId !== context.userId && session.metadata?.buyer_id !== context.userId)) return { error: "This payment does not belong to your account." };
      return { status: paymentState(session.payment_status), test: !session.livemode };
    } catch (error) { return { error: getStripeErrorMessage(error) }; }
  });

export const createSafeCheckoutTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ returnUrl: z.string().url() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: roles, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).in("role", ["admin", "owner"]);
    if (error || !roles?.length) return { error: "Admin access required." };
    try { data.returnUrl = validatePaymentReturnUrl(data.returnUrl, process.env["PUBLIC_APP_URL"]); }
    catch { return { error: "Invalid return address." }; }
    const { createStripeClient, getStripeErrorMessage } = await import("@/lib/stripe.server");
    try {
      const stripe = createStripeClient("sandbox");
      const found = await stripe.customers.search({ query: `metadata['userId']:'${context.userId}'`, limit: 1 });
      const customer = found.data[0] ?? await stripe.customers.create({ metadata: { userId: context.userId } });
      const session = await stripe.checkout.sessions.create({
        ui_mode: "embedded_page", mode: "payment", customer: customer.id,
        line_items: [{ price_data: { currency: "usd", product_data: { name: "PullBid checkout verification (test only)" }, unit_amount: 100 }, quantity: 1 }],
        return_url: data.returnUrl, metadata: { userId: context.userId, verification_only: "true" },
        payment_intent_data: { description: "PullBid checkout verification (test only)" },
      });
      return { clientSecret: session.client_secret };
    } catch (error) { return { error: getStripeErrorMessage(error) }; }
  });