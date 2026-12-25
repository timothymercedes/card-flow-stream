import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { trustedCheckoutOrigin } from "./checkoutReturnOrigin";

import { BAZAAR_CHECKOUT_NOT_OPEN } from "./bazaarCheckout";

const line = z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(50) });
const address = z.object({ name: z.string().max(120), line1: z.string().max(200), line2: z.string().max(200).optional(), city: z.string().max(100), state: z.string().max(2), postalCode: z.string().max(10), country: z.literal("US"), phone: z.string().max(30).optional() });

/**
 * Shared by Buy Now and cart checkout. The address decides the payment account (bazaarCheckoutGate): the published
 * site takes real payments only, and only while the Owner has them open; every other address takes test payments only.
 */
export const startBazaarCheckout = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ source: z.enum(["buy_now", "cart"]), items: z.array(line).min(1).max(50), address, environment: z.enum(["sandbox", "live"]) }).parse(i))
  .handler(async ({ data, context }) => {
    const { bazaarCheckoutStatus } = await import("./bazaarRelease.server");
    const gate = await bazaarCheckoutStatus();
    // The page sends the environment it was told; a different one means it is out of date, and nothing starts.
    if (!gate.open || !gate.environment || data.environment !== gate.environment) return { error: BAZAAR_CHECKOUT_NOT_OPEN };
    const origin = trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"]);
    const email = (context.claims as { email?: string } | undefined)?.email ?? null;
    // Hidden test items: only verified admins/owners, and only with a test payment (the engine and the database repeat this).
    const allowPrivateTest = gate.environment === "sandbox" && await assertOrderAdmin(context.supabase, context.userId).then(() => true, () => false);
    const { startBazaarCheckout: start } = await import("@/lib/bazaarCheckout.server");
    return start({ userId: context.userId, email, environment: gate.environment, source: data.source, items: data.items, address: data.address, returnOrigin: origin, allowPrivateTest });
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

/** Staff refund on a paid PB Bazaar order, through the order's own payment account. `amountCents` omitted = everything that is left. */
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

/** For the checkout and cart pages: which payment account this address uses and whether PB Bazaar checkout may start. Reveals nothing else. */
export const getBazaarCheckoutStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { bazaarCheckoutStatus } = await import("./bazaarRelease.server");
  return bazaarCheckoutStatus();
});

type ReleaseView = { applied: true; liveEnabled: boolean; updatedAt: string | null; realPaidOrders: number; realPaidCents: number; realUnpaidOpen: number } | { applied: false; reason: "not_ready" | "owner_only" };
const readRelease = (data: unknown): ReleaseView => {
  const r = (data ?? {}) as Record<string, unknown>;
  return { applied: true, liveEnabled: r["live_enabled"] === true, updatedAt: typeof r["updated_at"] === "string" ? r["updated_at"] : null,
    realPaidOrders: Number(r["real_paid_orders"] ?? 0), realPaidCents: Number(r["real_paid_cents"] ?? 0), realUnpaidOpen: Number(r["real_unpaid_open"] ?? 0) };
};

/** Owner only (the database refuses everyone else): whether real PB Bazaar payments are open, and what they have brought in. */
export const getBazaarPaymentRelease = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReleaseView> => {
    const { data, error } = await (context.supabase as any).rpc("owner_bazaar_payment_release");
    if (error) return { applied: false, reason: error.code === "PGRST202" ? "not_ready" : "owner_only" };
    return readRelease(data);
  });

/** Owner only, with the personal staff code unlocked: open or close real PB Bazaar payments. The database checks the Owner again and keeps the note. */
export const setBazaarLivePayments = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ on: z.boolean(), note: z.string().trim().min(10).max(300) }).parse(i))
  .handler(async ({ data, context }) => {
    const { assertStaffCodeUnlocked } = await import("./staffCode.server");
    try { await assertStaffCodeUnlocked(context.supabase); } catch (e) { return { ok: false as const, message: (e as Error).message }; }
    const { error } = await (context.supabase as any).rpc("owner_set_bazaar_live_payments", { _on: data.on, _note: data.note });
    if (!error) return { ok: true as const };
    const m = String(error.message ?? "");
    return { ok: false as const, message: error.code === "PGRST202" ? "The database change for real PB Bazaar payments has not been applied yet. Nothing was changed."
      : m.includes("Only the Owner") ? "Only the Owner can open or close PB Bazaar payments."
      : m.includes("staff authorization code") ? "Enter your staff authorization code to continue."
      : m.includes("at least 10 characters") ? "Write a note of at least 10 characters."
      : "The change could not be saved. Nothing was changed." };
  });
