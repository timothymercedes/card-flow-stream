import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/**
 * Local Pickup ID checks for members, and the Owner's switches for real pickup payments and real (billed) ID checks.
 * The kind of check (real or test) is the one this address uses; a caller never chooses it.
 */
async function idTools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { pickupIdCheckStatus, pickupSettleOpen } = await import("./pickupRelease.server");
  const status = await pickupIdCheckStatus(supabaseAdmin as never);
  // Results of checks already made are read wherever that kind of check belongs, even while new checks are closed.
  const readable = !!status.environment && await pickupSettleOpen(status.environment);
  let stripe: import("./pickupIdentity.server").IdProvider | null = null;
  if (readable && status.environment) {
    try { stripe = (await import("@/lib/paymentClients.server")).createStripeClient(status.environment) as never; } catch { stripe = null; }
  }
  return { db: supabaseAdmin, status, stripe, id: await import("./pickupIdentity.server") };
}

/** The signed-in member's own ID check: verified, not started, waiting, or why it must be tried again. Costs nothing. */
export const getMyPickupIdCheck = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, status, stripe, id } = await idTools();
    const view = await id.identityCheckState(db, stripe, status.environment ?? "live", context.userId);
    return { ...view, canStart: status.open, test: status.environment === "sandbox" };
  });

/** The signed-in member starts (or continues) their own ID check and gets the provider's page to open. */
export const startMyPickupIdCheck = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ from: z.enum(["pickup", "checkout"]).default("pickup"), listingId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, status, stripe, id } = await idTools();
    if (!status.open || !status.environment || !stripe) return { ok: true as const, state: "closed" as const, reason: null, url: null };
    const { trustedCheckoutOrigin } = await import("./checkoutReturnOrigin");
    const origin = trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"]);
    const returnUrl = data.from === "checkout" && data.listingId ? `${origin}/pickup/checkout/${data.listingId}` : `${origin}/pickup?tab=mine`;
    return id.startIdentityCheck(db, stripe, status.environment, { userId: context.userId, returnUrl });
  });

type ReleaseView = { applied: true; livePayments: boolean; paidIdChecks: boolean; idCheckLimit: number; programmeOn: boolean; updatedAt: string | null;
  realPaidPickups: number; realPaidCents: number; realWaiting: number; idChecksFinished: number; idChecksPassed: number; idChecksOpen: number } | { applied: false; reason: "not_ready" | "owner_only" };

/** Owner only (the database refuses everyone else): both switches and what real pickups and real ID checks amount to. */
export const getPickupPaymentRelease = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReleaseView> => {
    const { data, error } = await (context.supabase as any).rpc("owner_pickup_payment_release");
    if (error) return { applied: false, reason: error.code === "PGRST202" ? "not_ready" : "owner_only" };
    const r = (data ?? {}) as Record<string, unknown>, n = (k: string) => Number(r[k] ?? 0);
    return { applied: true, livePayments: r["live_payments_enabled"] === true, paidIdChecks: r["paid_id_checks_enabled"] === true, idCheckLimit: n("id_check_limit_30d"), programmeOn: r["programme_enabled"] === true,
      updatedAt: typeof r["updated_at"] === "string" ? r["updated_at"] : null, realPaidPickups: n("real_paid_pickups"), realPaidCents: n("real_paid_cents"), realWaiting: n("real_waiting_payment"),
      idChecksFinished: n("real_id_checks_finished"), idChecksPassed: n("real_id_checks_passed"), idChecksOpen: n("real_id_checks_open") };
  });

const refusal = (error: { code?: string; message?: string }) => {
  const m = String(error.message ?? "");
  return error.code === "PGRST202" ? "The database change for real Local Pickup payments has not been applied yet. Nothing was changed."
    : m.includes("Only the Owner") ? "Only the Owner can open or close Local Pickup payments and ID checks."
    : m.includes("staff authorization code") ? "Enter your staff authorization code to continue."
    : m.includes("at least 10 characters") ? "Write a note of at least 10 characters."
    : m.includes("between 1 and 10") ? "The limit must be between 1 and 10."
    : "The change could not be saved. Nothing was changed.";
};
/** Owner only, with the personal staff code unlocked: open or close real pickup payments or real ID checks. The database checks both again and keeps the note. */
export const setPickupRelease = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ what: z.enum(["payments", "id_checks"]), on: z.boolean(), note: z.string().trim().min(10).max(300) }).parse(i))
  .handler(async ({ data, context }) => {
    const { assertStaffCodeUnlocked } = await import("./staffCode.server");
    try { await assertStaffCodeUnlocked(context.supabase); } catch (e) { return { ok: false as const, message: (e as Error).message }; }
    const { error } = await (context.supabase as any).rpc("owner_set_pickup_release", { _what: data.what, _on: data.on, _note: data.note });
    return error ? { ok: false as const, message: refusal(error) } : { ok: true as const };
  });
/** Owner only: how many failed ID checks one member may run in 30 days. */
export const setPickupIdCheckLimit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ limit: z.number().int().min(1).max(10), note: z.string().trim().min(10).max(300) }).parse(i))
  .handler(async ({ data, context }) => {
    const { assertStaffCodeUnlocked } = await import("./staffCode.server");
    try { await assertStaffCodeUnlocked(context.supabase); } catch (e) { return { ok: false as const, message: (e as Error).message }; }
    const { error } = await (context.supabase as any).rpc("owner_set_pickup_id_check_limit", { _limit: data.limit, _note: data.note });
    return error ? { ok: false as const, message: refusal(error) } : { ok: true as const };
  });
