import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { trustedCheckoutOrigin } from "./checkoutReturnOrigin";

/**
 * Local Pickup checkout. The payment account is the one this address uses (real on the published site, test elsewhere);
 * a caller never chooses it. Starting a checkout needs it to be open (the Owner's switch for real payments, the separate
 * test backend for test ones); reading a receipt or refunding a payment already made only needs the right address.
 */
async function tools(need: "start" | "settle" = "settle") {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { pickupCheckoutStatus, pickupSettleOpen } = await import("./pickupRelease.server");
  const status = await pickupCheckoutStatus(supabaseAdmin as never);
  if (!status.environment || (need === "start" ? !status.open : !(await pickupSettleOpen(status.environment)))) throw new Error("Local Pickup checkout isn't open yet.");
  const { createStripeClient } = await import("@/lib/paymentClients.server");
  return { db: supabaseAdmin, stripe: createStripeClient(status.environment), environment: status.environment, c: await import("./pickupCheckout.server") };
}

/** Which payment account Local Pickup uses at this address and whether a checkout may start, for the checkout page. */
export const getPickupCheckoutStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { pickupCheckoutStatus } = await import("./pickupRelease.server");
  return pickupCheckoutStatus(supabaseAdmin as never);
});
const order = (d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d);

export const startPickupCheckoutFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ listingId: z.string().uuid(), policyAccepted: z.boolean(), useCredit: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    let t: Awaited<ReturnType<typeof tools>>;
    try { t = await tools("start"); } catch { return { ok: false as const, unavailable: true, error: "Local Pickup checkout isn't open yet." }; }
    const { db, stripe, c, environment } = t;
    const origin = trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"]);
    let customerId: string | undefined;
    try {
      const { resolveOwnedCustomer } = await import("./stripeOwnership");
      customerId = await resolveOwnedCustomer(stripe, context.userId, (context.claims as { email?: string } | undefined)?.email ?? null, environment);
    } catch { return { ok: false as const, unavailable: false, error: "The payment form couldn't be opened. No payment was taken. Please try again." }; }
    // Existing rules, unchanged: weekly tiered seller commission (kept on record only where test payments may settle orders,
    // otherwise a read-only estimate) and the buyer-paid card-processing line Marketplace checkout uses. No Marketplace buyer fee.
    const { allocateOrderCommissions } = await import("./feePolicy.server");
    const { calculateFees } = await import("./stripe.server");
    const { teamTestBackend } = await import("./teamTestEnvironment");
    // A real sale takes its place in the seller's commission tier; a test one does only on the separate test backend.
    const keepCommission = environment === "live" || teamTestBackend(process.env);
    const charges: import("./pickupCheckout.server").PickupCharges = async (x) => {
      const commissionCents = (await allocateOrderCommissions(db, x.sellerId, [{ id: x.orderId, itemCents: x.merchandiseCents }], keepCommission)).get(x.orderId) ?? 0;
      // Commission is worked out on the item price alone: the 2% protection fee is never part of its base and is recorded apart.
      // Wallet credit pays part of the price, so the card-processing line covers only what the card pays.
      const extra = x.protectionFeeCents + x.taxCents - x.creditCents;
      const fees = calculateFees(x.merchandiseCents + Math.min(0, extra), { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: commissionCents, extraChargeCents: Math.max(0, extra), feeSplitMode: "buyer", buyerProcessingCapRate: 0 });
      // The card is entered only after the price is shown, so its type is unknown here and a debit or prepaid card may
      // not be asked to pay processing: the buyer's card-processing line is zero and PullBid Live absorbs the cost.
      return { commissionCents, processingFeeCents: fees.buyerProcessingFee };
    };
    const r = await c.startPickupCheckout(db, stripe, { buyerId: context.userId, listingId: data.listingId, environment, policyAccepted: data.policyAccepted, useCredit: data.useCredit, customerId, charges, returnUrl: `${origin}/pickup/receipt/{ORDER}?session_id={CHECKOUT_SESSION_ID}` });
    return r;
  });
export const cancelPickupCheckoutFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(order)
  .handler(async ({ data, context }) => { const { db, stripe, c } = await tools(); return c.cancelPickupCheckout(db, stripe, context.userId, data.orderId); });
/**
 * The receipt for the buyer or the seller. Read-only: returning from the payment page never marks anything paid.
 * Payment is recorded only by the card processor's signed notice or the server's own every-minute recovery;
 * `confirming` tells the page a payment session exists and the result is still on its way.
 */
export const getPickupReceiptFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(order)
  .handler(async ({ data, context }) => {
    const { db, c } = await tools();
    const r = await c.pickupReceipt(db, context.userId, data.orderId);
    return r.ok ? { ok: true as const, receipt: r.receipt, confirming: !!r.session } : r;
  });
/** Staff only: send the refund a confirmed decision calls for. Recorded only when the card processor confirms it. */
export const refundPickupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), merchandiseCents: z.number().int().min(0).max(100_000_000), feeCents: z.number().int().min(0).max(1_000_000), processingCents: z.number().int().min(0).max(10_000_000).default(0), tax: z.enum(["all", "none"]), reason: z.string().trim().min(10).max(500), key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, stripe, c } = await tools();
    const { assertPickupStaff } = await import("./pickupCenter.server");
    try { await assertPickupStaff(db, context.userId); } catch { return { ok: false as const, pending: false, error: "Staff only." }; }
    const r = await c.refundPickup(db, stripe, { ...data, reason: `${data.reason} (by ${context.userId})` });
    if (r.ok && !r.already && r.refundedCents > 0) {
      const { data: o } = await (db as any).from("orders").select("buyer_id,order_number").eq("id", data.orderId).maybeSingle();
      if (o?.buyer_id) {
        const { sendEventEmail } = await import("./eventEmails.server");
        await sendEventEmail(db, o.buyer_id, "refund_dispute", { eventId: `pickup-refund-${data.key}`, headline: `A refund of $${(r.refundedCents / 100).toFixed(2)} was sent for your Local Pickup order`,
          path: `/pickup/receipt/${data.orderId}`, ...(o.order_number ? { reference: String(o.order_number) } : {}) });
      }
    }
    return r;
  });
/** Owner only: sales tax collected, returned and held for pickups, per payment environment. */
export const getPickupTaxSummaryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, c } = await tools();
    const { assertPickupOwner } = await import("./pickupCenter.server");
    try { await assertPickupOwner(db, context.userId); } catch { return null; }
    return c.pickupTaxSummary(db);
  });
/** Owner only: pickup sales (item totals, commission, seller earnings, card processing, protection fees) and sales tax, per payment environment. */
export const getPickupSalesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, c } = await tools();
    const { assertPickupOwner } = await import("./pickupCenter.server");
    try { await assertPickupOwner(db, context.userId); } catch { return null; }
    return { sales: await c.pickupSalesSummary(db), tax: await c.pickupTaxSummary(db) };
  });
