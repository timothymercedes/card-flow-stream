import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deliverStaffCaseAlertsNow } from "./staffCaseAlerts.server";

/**
 * Called right after a member asks PullBid Live to step in on an order, so staff phones are alerted at once instead
 * of at the next hourly run. It takes no input and only sends alerts the database already queued for real cases.
 */
export const announceStaffHelpRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async () => {
  try { await deliverStaffCaseAlertsNow(); } catch { /* the bell notice already exists; the hourly run retries the phone alert */ }
  return { ok: true as const };
});
