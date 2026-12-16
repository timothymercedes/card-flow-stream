import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { checkStaffAccess, endStaffAccess } from "./staffAccess.server";

/** Is this access still open? `active` keeps it alive only when the staff member was actually active. */
export const checkStaffAccessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ session: z.string().uuid(), active: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    const state = await checkStaffAccess(context.supabase as never, data.session, data.active);
    return state.active ? { active: true as const, expiresAt: state.expiresAt } : { active: false as const, reason: state.reason };
  });

/** The staff member locks one section again, or every open section when signing out. */
export const endStaffAccessFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ session: z.string().uuid().nullable(), why: z.enum(["manual", "signed_out"]).default("manual") }).parse(d))
  .handler(async ({ data, context }) => ({ ended: await endStaffAccess(context.supabase as never, data.session, data.why) }));
