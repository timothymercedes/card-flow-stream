import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { checkoutSessionOwnedBy, paymentState, purchaseOrderIds } from "./paymentConfirmation";
import { validatePaymentReturnUrl } from "./checkoutReturnOrigin";
import { marketplaceCheckoutOptions } from "./marketplaceCheckoutOptions";

export const getCheckoutConfirmation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ sessionId: z.string().regex(/^cs_[a-zA-Z0-9_]+$/), environment: z.enum(["sandbox", "live"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const { createStripeClient, getStripeErrorMessage } = await import("@/lib/paymentClients.server");
    try {
      if (!/^[0-9a-f-]{36}$/i.test(context.userId)) return { error: "This payment does not belong to your account." };
      // Prove that our own server created this exact payment page for this caller before asking Stripe
      // to spend a request on a caller-supplied identifier. Staff verification payments and members' own
      // purchases are both recorded when their page is created.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: ownership, error: ownershipError } = await supabaseAdmin
        .from("checkout_verification_sessions")
        .select("session_id")
        .eq("session_id", data.sessionId)
        .eq("user_id", context.userId)
        .eq("environment", data.environment)
        .maybeSingle();
      if (ownershipError || !ownership) return { error: "This payment does not belong to your account." };
      const stripe = createStripeClient(data.environment);
      // Read this one payment directly and show it only if its labels and its payment account both name the caller.
      let session: Awaited<ReturnType<typeof stripe.checkout.sessions.retrieve>>;
      try { session = await stripe.checkout.sessions.retrieve(data.sessionId, { expand: ["customer"] }); }
      catch { return { error: "This payment does not belong to your account." }; }
      if (!checkoutSessionOwnedBy(session, context.userId)) return { error: "This payment does not belong to your account." };
      if (session.metadata?.["verification_only"] === "true") {
        // Only owners/admins can start verification payments, so only they may read one.
        const { data: roles, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).in("role", ["admin", "owner"]);
        if (roleError || !roles?.length) return { error: "This payment does not belong to your account." };
      } else {
        // A purchase: it must name orders, and every one must be the caller's own.
        const orderIds = purchaseOrderIds(session.metadata);
        if (!orderIds.length) return { error: "This payment does not belong to your account." };
        const { data: mine, error: ordersError } = await context.supabase.from("orders").select("id").in("id", orderIds).eq("buyer_id", context.userId);
        if (ordersError || (mine?.length ?? 0) !== orderIds.length) return { error: "This payment does not belong to your account." };
      }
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
    const { createStripeClient, getStripeErrorMessage, onLiveSite } = await import("@/lib/paymentClients.server");
    if (onLiveSite()) return { error: "Test checkouts run only in the private test environment, never on the live site." };
    try {
      const stripe = createStripeClient("sandbox");
      const found = await stripe.customers.search({ query: `metadata['userId']:'${context.userId}'`, limit: 1 });
      const customer = found.data[0] ?? await stripe.customers.create({ metadata: { userId: context.userId } });
      const session = await stripe.checkout.sessions.create({
        ui_mode: "embedded_page", mode: "payment", customer: customer.id,
        ...marketplaceCheckoutOptions(),
        line_items: [{ price_data: { currency: "usd", product_data: { name: "PullBid checkout verification (test only)" }, unit_amount: 100 }, quantity: 1 }],
        return_url: data.returnUrl, metadata: { userId: context.userId, verification_only: "true" },
        payment_intent_data: { description: "PullBid checkout verification (test only)" },
      });
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error: ownershipError } = await supabaseAdmin.from("checkout_verification_sessions").insert({
        session_id: session.id, user_id: context.userId, environment: "sandbox",
      });
      if (ownershipError) return { error: "Payment verification could not be saved. No payment was confirmed." };
      return { clientSecret: session.client_secret };
    } catch (error) { return { error: getStripeErrorMessage(error) }; }
  });
