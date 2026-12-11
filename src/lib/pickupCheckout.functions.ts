import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { trustedCheckoutOrigin } from "./checkoutReturnOrigin";

/** Local Pickup checkout. Test Mode only: this file never asks for a real payment, and the database refuses one as well. */
async function tools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { createStripeClient } = await import("@/lib/stripe.server");
  return { db: supabaseAdmin, stripe: createStripeClient("sandbox"), c: await import("./pickupCheckout.server") };
}
const order = (d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d);

export const startPickupCheckoutFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ listingId: z.string().uuid(), policyAccepted: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, stripe, c } = await tools();
    const origin = trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"]);
    let customerId: string | undefined;
    try {
      const { resolveOwnedCustomer } = await import("./stripeOwnership");
      customerId = await resolveOwnedCustomer(stripe, context.userId, (context.claims as { email?: string } | undefined)?.email ?? null, "sandbox");
    } catch { return { ok: false as const, unavailable: false, error: "The payment form couldn't be opened. No payment was taken. Please try again." }; }
    const r = await c.startPickupCheckout(db, stripe, { buyerId: context.userId, listingId: data.listingId, environment: "sandbox", policyAccepted: data.policyAccepted, customerId, returnUrl: `${origin}/pickup/receipt/{ORDER}?session_id={CHECKOUT_SESSION_ID}` });
    return r;
  });
export const cancelPickupCheckoutFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(order)
  .handler(async ({ data, context }) => { const { db, stripe, c } = await tools(); return c.cancelPickupCheckout(db, stripe, context.userId, data.orderId); });
/** The receipt for the buyer or the seller. For the buyer returning from payment it first confirms the payment with the card processor. */
export const getPickupReceiptFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(order)
  .handler(async ({ data, context }) => {
    const { db, stripe, c } = await tools();
    let r = await c.pickupReceipt(db, context.userId, data.orderId);
    if (r.ok && r.session) {
      try { const s = await c.settlePickupSession(db, stripe, r.session, "sandbox"); if (s.outcome !== "pending") r = await c.pickupReceipt(db, context.userId, data.orderId); }
      catch (e) { console.error("[pickup-checkout] confirm", (e as Error).message); }
    }
    return r.ok ? { ok: true as const, receipt: r.receipt } : r;
  });
/** Staff only: send the refund a confirmed decision calls for. Recorded only when the card processor confirms it. */
export const refundPickupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), merchandiseCents: z.number().int().min(0).max(100_000_000), feeCents: z.number().int().min(0).max(1_000_000), tax: z.enum(["all", "none"]), reason: z.string().trim().min(10).max(500), key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, stripe, c } = await tools();
    const { assertPickupStaff } = await import("./pickupCenter.server");
    try { await assertPickupStaff(db, context.userId); } catch { return { ok: false as const, pending: false, error: "Staff only." }; }
    return c.refundPickup(db, stripe, { ...data, reason: `${data.reason} (by ${context.userId})` });
  });
/** Owner only: sales tax collected, returned and held for pickups, per payment environment. */
export const getPickupTaxSummaryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, c } = await tools();
    const { assertPickupOwner } = await import("./pickupCenter.server");
    try { await assertPickupOwner(db, context.userId); } catch { return null; }
    return c.pickupTaxSummary(db);
  });
