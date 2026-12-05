import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { activityEventSchema } from "./activityNotify";
import { sendActivityAlert } from "./activityNotify.server";

/** Tells the other member about something the caller just did (bid, offer, order step, follow, live invite…).
 *  The server re-reads the record and decides the recipient and wording; a refused event sends nothing. */
export const notifyActivityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => activityEventSchema.parse(d))
  .handler(async ({ data, context }) => {
    try { return await sendActivityAlert(context.userId, data); }
    catch (e) { console.error("activity notify failed", (e as Error)?.message); return { ok: false as const, sent: 0, reason: "error" }; }
  });
