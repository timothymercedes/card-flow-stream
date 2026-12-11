import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** Local Pickup Center server functions. The member is always the verified caller; staff and Owner roles are rechecked in the server module. */
async function tools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, s: await import("./pickupCenter.server") };
}
const order = z.object({ orderId: z.string().uuid() });
const place = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), address: z.string().trim().min(5).max(300) }).nullable();
const reading = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100000), readingAt: z.string().datetime() });

export const getPickupsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.listPickups(db, context.userId); });
export const proposeAppointmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ startsAt: z.string().datetime(), place }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.proposeAppointment(db, context.userId, data.orderId, data.startsAt, data.place); });
export const answerAppointmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ appointmentId: z.string().uuid(), accept: z.boolean(), place }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.answerAppointment(db, context.userId, data.appointmentId, data.accept, data.place); });
export const pickupStepFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ step: z.enum(["agree_extension", "cant_find", "accept_item", "no_show"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, s } = await tools();
    if (data.step === "agree_extension") return s.agreeExtension(db, context.userId, data.orderId);
    if (data.step === "cant_find") return s.coordinationExtend(db, context.userId, data.orderId);
    if (data.step === "accept_item") return s.acceptItem(db, context.userId, data.orderId);
    return s.reportNoShow(db, context.userId, data.orderId);
  });
export const meetingAddressFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.meetingAddress(db, context.userId, data.orderId); });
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
  .handler(async ({ context }) => { const { db, s } = await tools(); try { return await s.staffOverview(db, context.userId); } catch { return null; } });
export const decidePickupCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ caseId: z.string().uuid(), decision: z.enum(["confirmed", "dismissed"]), reason: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.decideCase(db, context.userId, data.caseId, data.decision, data.reason); });
export const reviewPickupSuspensionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), lift: z.boolean(), note: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.reviewSuspension(db, context.userId, data.userId, data.lift, data.note); });
export const getPickupOwnerFinanceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); try { return await s.ownerFinance(db, context.userId); } catch { return null; } });
export const setPickupSettingsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ patch: z.record(z.string().regex(/^[a-z_]{3,60}$/), z.union([z.number().int().min(0).max(10_000_000), z.boolean()])), reason: z.string().trim().min(5).max(500) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.ownerSetSettings(db, context.userId, data.patch, data.reason); });
export const recordFundOutflowFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["provider_expense", "owner_withdrawal"]), cents: z.number().int().min(1).max(100_000_000), note: z.string().trim().min(5).max(500), key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.ownerRecordFundOutflow(db, context.userId, data.kind, data.cents, data.note, data.key); });
