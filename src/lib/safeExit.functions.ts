import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** PullBid Safe Exit. The member is always the verified caller; staff roles are rechecked in the database. */
async function tools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, s: await import("./safeExit.server") };
}
const order = z.object({ orderId: z.string().uuid() });
const code = z.string().regex(/^\d{6}$/);

export const getSafeExitStateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.safeExitState(db, context.userId, data.orderId); });
export const setSafetyCodeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ code }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.setCode(db, context.userId, data.orderId, data.code); });
export const meetingEndedFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.meetingEnded(db, context.userId, data.orderId); });
export const confirmSafeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ code: z.string().max(12) }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.confirmSafe(db, context.userId, data.orderId, data.code); });
export const safeExitReportFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => order.extend({ kind: z.enum(["unsafe", "recovery_request"]), note: z.string().trim().max(1000).nullable() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.report(db, context.userId, data.orderId, data.kind, data.note); });
export const getSafeExitDueFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.dueFor(db, context.userId); });
export const getSafetyCenterFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.safetyCenter(db, context.userId); });
export const safetyStaffActFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ incidentId: z.string().uuid(), action: z.enum(["acknowledge", "assign_self", "contact_attempt", "escalate", "resolve"]), note: z.string().trim().max(2000).nullable() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.staffAct(db, context.userId, data.incidentId, data.action, data.note); });
