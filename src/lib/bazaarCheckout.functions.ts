import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { trustedCheckoutOrigin } from "./checkoutReturnOrigin";

import { BAZAAR_CHECKOUT_NOT_OPEN } from "./bazaarCheckout";

const line = z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(50) });
const address = z.object({ name: z.string().max(120), line1: z.string().max(200), line2: z.string().max(200).optional(), city: z.string().max(100), state: z.string().max(2), postalCode: z.string().max(10), country: z.literal("US"), phone: z.string().max(30).optional() });

/** Shared by Buy Now and cart checkout. Test payments only, so it runs only off the published site; the published site answers "not open yet". */
export const startBazaarCheckout = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ source: z.enum(["buy_now", "cart"]), items: z.array(line).min(1).max(50), address, environment: z.enum(["sandbox", "live"]) }).parse(i))
  .handler(async ({ data, context }) => {
    const { onLiveSite } = await import("./paymentClients.server");
    if (onLiveSite() || data.environment !== "sandbox") return { error: BAZAAR_CHECKOUT_NOT_OPEN };
    const origin = trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"]);
    const email = (context.claims as { email?: string } | undefined)?.email ?? null;
    // Private test items: only verified admins/owners, and this function is already sandbox-only.
    const allowPrivateTest = await assertOrderAdmin(context.supabase, context.userId).then(() => true, () => false);
    const { startBazaarCheckout: start } = await import("@/lib/bazaarCheckout.server");
    return start({ userId: context.userId, email, source: data.source, items: data.items, address: data.address, returnOrigin: origin, allowPrivateTest });
  });

async function assertOrderAdmin(supabase: any, userId: string) {
  const [a, o] = await Promise.all([supabase.rpc("has_role", { _user_id: userId, _role: "admin" }), supabase.rpc("has_role", { _user_id: userId, _role: "owner" })]);
  if (!a.data && !o.data) throw new Error("Admins only.");
}

export const approveBazaarFulfillment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orderId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOrderAdmin(context.supabase, context.userId);
    const { authorizeBazaarFulfillment } = await import("@/lib/bazaarCheckout.server");
    return authorizeBazaarFulfillment(data.orderId, context.userId);
  });

/** Staff refund on a paid PB Bazaar order (test mode). `amountCents` omitted = everything that is left. */
export const refundBazaarOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orderId: z.string().uuid(), amountCents: z.number().int().min(1).max(10_000_000).optional(), reason: z.string().trim().min(3).max(300), cancelOrder: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOrderAdmin(context.supabase, context.userId);
    const { refundBazaarOrder: run } = await import("@/lib/bazaarAfterSale.server");
    return run({ orderId: data.orderId, staffId: context.userId, amountCents: data.cancelOrder ? null : data.amountCents ?? null, reason: data.reason, cancelOrder: data.cancelOrder });
  });

export const markBazaarShipped = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orderId: z.string().uuid(), carrier: z.string().trim().min(2).max(40), tracking: z.string().trim().min(4).max(80) }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOrderAdmin(context.supabase, context.userId);
    const { markBazaarShipped: run } = await import("@/lib/bazaarAfterSale.server");
    return run(data.orderId, context.userId, data.carrier, data.tracking);
  });

export const markBazaarDelivered = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ orderId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    await assertOrderAdmin(context.supabase, context.userId);
    const { markBazaarDelivered: run } = await import("@/lib/bazaarAfterSale.server");
    return run(data.orderId, context.userId);
  });
