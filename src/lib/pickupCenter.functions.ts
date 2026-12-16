import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { z } from "zod";

/** Local Pickup Center server functions. The member is always the verified caller; staff and Owner roles are rechecked in the server module. */
async function tools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, s: await import("./pickupCenter.server") };
}
async function requirePickupStaffSession(context: { supabase: any }) {
  const active = await context.supabase.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("forbidden");
  await assertStaffCodeUnlocked(context.supabase);
}
const order = z.object({ orderId: z.string().uuid() });
const place = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), address: z.string().trim().min(5).max(300) }).nullable();
const reading = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100000), readingAt: z.string().datetime() });
export const PICKUP_SETTING_KEYS = ["enabled", "fee_bps", "fee_cap_cents", "no_show_bps", "no_show_cap_cents", "compensation_bps", "seller_verification_fee_cents", "seller_verification_threshold_cents", "arrival_radius_ft", "departure_radius_ft", "max_accuracy_m", "max_reading_age_s", "early_checkin_minutes", "grace_minutes", "coordination_minutes", "address_release_minutes", "schedule_days", "max_extension_days", "reschedule_notice_hours", "no_show_response_hours", "rejection_response_hours", "strike_limit", "code_ttl_minutes", "payout_hours"] as const;
const pickupSettingPatch = z.record(z.string(), z.union([z.number().int().min(0).max(10_000_000), z.boolean()])).refine(patch => Object.keys(patch).length > 0 && Object.keys(patch).every(key => (PICKUP_SETTING_KEYS as readonly string[]).includes(key)), "Unknown pickup setting");

export const getPickupsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.listPickups(db, context.userId); });
export const proposeAppointmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ startsAt: z.string().datetime(), place }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.proposeAppointment(db, context.userId, data.orderId, data.startsAt, data.place); });
export const answerAppointmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ appointmentId: z.string().uuid(), accept: z.boolean(), place }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, s } = await tools();
    const r = await s.answerAppointment(db, context.userId, data.appointmentId, data.accept, data.place);
    if (r.ok && data.accept) {
      // Both people get the confirmation by email; the meeting place and codes stay inside the app.
      const { data: a } = await (db as any).from("order_pickup_appointments").select("id,status,order_id").eq("id", data.appointmentId).maybeSingle();
      const { data: o } = a?.status === "confirmed" ? await (db as any).from("orders").select("buyer_id,seller_id,order_number").eq("id", a.order_id).maybeSingle() : { data: null };
      if (o) {
        const { sendEventEmail } = await import("./eventEmails.server");
        for (const [who, path] of [[o.buyer_id, `/orders?pickup=${a.order_id}`], [o.seller_id, `/store?section=orders&tab=pickup&order=${a.order_id}`]] as const)
          if (who) await sendEventEmail(db, who, "pickup", { eventId: `confirmed-${a.id}`, path, ...(o.order_number ? { reference: String(o.order_number) } : {}) });
      }
    }
    return r;
  });
export const pickupStepFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ step: z.enum(["agree_extension", "cant_find", "accept_item", "no_show", "postpone", "ready_early"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, s } = await tools();
    if (data.step === "ready_early") return s.readyEarly(db, context.userId, data.orderId);
    if (data.step === "postpone") return s.postponeAppointment(db, context.userId, data.orderId);
    if (data.step === "agree_extension") return s.agreeExtension(db, context.userId, data.orderId);
    if (data.step === "cant_find") return s.coordinationExtend(db, context.userId, data.orderId);
    if (data.step === "accept_item") return s.acceptItem(db, context.userId, data.orderId);
    return s.reportNoShow(db, context.userId, data.orderId);
  });
export const mutualFindFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ confirm: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.mutualFind(db, context.userId, data.orderId, data.confirm); });
export const meetingAddressFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.meetingAddress(db, context.userId, data.orderId); });
export const addressAccessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ mode: z.enum(["automatic", "released", "disabled"]) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.setAddressAccess(db, context.userId, data.orderId, data.mode); });
export const pickupLocationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ reading, arriving: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return data.arriving ? s.checkIn(db, context.userId, data.orderId, data.reading) : s.locationUpdate(db, context.userId, data.orderId, data.reading); });
export const rejectItemFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ reason: z.string().regex(/^[a-z_]{3,40}$/), statement: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.rejectItem(db, context.userId, data.orderId, data.reason, data.statement); });
export const reportUnsafeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ note: z.string().trim().max(2000).nullable() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.reportUnsafe(db, context.userId, data.orderId, data.note || null); });
export const safetyAnswerFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ answer: z.enum(["okay", "ready", "cant_find", "more_time", "merchandise_problem", "unsafe"]), note: z.string().trim().max(2000).nullable() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.safetyAnswer(db, context.userId, data.orderId, data.answer, data.note || null); });
export const respondCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ caseId: z.string().uuid(), response: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.respondCase(db, context.userId, data.caseId, data.response); });

export const getCompensationWalletFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.readWallet(db, context.userId); });
export const setWalletAutoApplyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.setWalletAutoApply(db, context.userId, data.on); });
export const getSellerDebtFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.readSellerDebt(db, context.userId); });

/** Staff and Owner reads answer null to anyone without the role, so the page can say so plainly. */
export const getPickupStaffFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); try { return await s.staffOverview(db, context.userId); } catch { return null; } });
export const decidePickupCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ caseId: z.string().uuid(), decision: z.enum(["confirmed", "dismissed"]), reason: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); return s.decideCase(db, context.userId, data.caseId, data.decision, data.reason); });
export const reviewPickupSuspensionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), lift: z.boolean(), note: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); return s.reviewSuspension(db, context.userId, data.userId, data.lift, data.note); });
export const getPickupOwnerFinanceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); try { return await s.ownerFinance(db, context.userId); } catch { return null; } });
export const setPickupSettingsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ patch: pickupSettingPatch, reason: z.string().trim().min(5).max(500) }).strict().parse(d))
  .handler(async ({ data, context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); return s.ownerSetSettings(db, context.userId, data.patch, data.reason); });
export const recordFundOutflowFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["provider_expense", "owner_withdrawal"]), cents: z.number().int().min(1).max(100_000_000), note: z.string().trim().min(5).max(500), key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { await requirePickupStaffSession(context); const { db, s } = await tools(); return s.ownerRecordFundOutflow(db, context.userId, data.kind, data.cents, data.note, data.key); });

/** Live check before the meeting address: Stripe Identity selfie check in Stripe's in-page window, Test Mode only. */
const LIVE_RETURN = { orders: "/orders", store: "/store#orders", pickup_buyer: "/pickup?tab=mine", pickup_seller: "/pickup?tab=sales" } as const;
export const startLivenessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ from: z.enum(["orders", "store", "pickup_buyer", "pickup_seller"]), attempt: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createStripeClient } = await import("@/lib/paymentClients.server");
    const { trustedCheckoutOrigin } = await import("./checkoutReturnOrigin");
    const { startLiveness } = await import("./pickupLiveness.server");
    // Used only if Stripe's window can't open in the page: Stripe then sends the person straight back to this screen.
    const returnUrl = `${trustedCheckoutOrigin(process.env["PUBLIC_APP_URL"])}${LIVE_RETURN[data.from]}`;
    return startLiveness(supabaseAdmin, createStripeClient("sandbox"), { orderId: data.orderId, userId: context.userId, returnUrl, attempt: data.attempt });
  });
export const checkLivenessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createStripeClient } = await import("@/lib/paymentClients.server");
    const { checkLiveness } = await import("./pickupLiveness.server");
    return checkLiveness(supabaseAdmin, createStripeClient("sandbox"), { orderId: data.orderId, userId: context.userId });
  });

/** Per-appointment safety selfie, taken with the device camera inside PullBid Live (no new ID check, no Stripe session). */
export const submitSafetySelfieFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ image: z.string().max(3_500_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { recordSelfie } = await import("./pickupSelfie.server");
    return recordSelfie(supabaseAdmin, { orderId: data.orderId, userId: context.userId, image: data.image });
  });
export const staffViewSafetySelfiesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ reason: z.string().trim().min(5).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePickupStaffSession(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { staffViewSelfies } = await import("./pickupSelfie.server");
    return staffViewSelfies(supabaseAdmin, context.userId, data.orderId, data.reason);
  });
