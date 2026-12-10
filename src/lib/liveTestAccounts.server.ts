// Designated real-money test accounts. The list lives in the database (live_test_accounts, managed by the
// Owner and Admins from the portal); the Owner's approval stays a server setting this code cannot change.
import { liveSalesSettings, liveSellerSalesOpen } from "./paymentConfirmation";

/** Account ids on the list, comma-joined. Any read failure gives an empty list, which means closed. */
export async function loadControlledTestAccountList(): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("live_test_accounts").select("user_id").limit(20);
    if (error || !data) return "";
    return data.map((r) => r.user_id).join(",");
  } catch { return ""; }
}

/** Settings for liveSalesAccess. The list is read only when the Owner's approval is on and public sales are closed. */
export async function controlledSalesSettings(env: Record<string, string | undefined>) {
  const base = liveSalesSettings(env);
  if (liveSellerSalesOpen(base.released) || base.controlledApproved !== "true") return { ...base, controlledAccounts: undefined };
  return { ...base, controlledAccounts: await loadControlledTestAccountList() };
}
