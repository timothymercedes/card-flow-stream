// Designated real-money test accounts. The list lives in the database (live_test_accounts, managed by the
// Owner from the Production Testing Center); the switch is the Owner's, in the same place.
import { LIVE_SALES_CLOSED_MESSAGE, bothControlledTesters, liveSalesSettings, liveSellerSalesOpen } from "./paymentConfirmation";
import { productionTestRefusal } from "./productionTesting";

/** Account ids on the list, comma-joined. Any read failure gives an empty list, which means closed. */
export async function loadControlledTestAccountList(): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("live_test_accounts").select("user_id").limit(20);
    if (error || !data) return "";
    return data.map((r) => r.user_id).join(",");
  } catch { return ""; }
}

/**
 * Settings for liveSalesAccess. Since Dec 16 2026 the Owner's approval is the switch in the Production Testing Center
 * (database, Owner only, off by default); the old approval server setting is no longer read. The switch and the list
 * are read only while public sales are closed, and anything unreadable means closed.
 */
export async function controlledSalesSettings(env: Record<string, string | undefined>) {
  const base = liveSalesSettings(env);
  if (liveSellerSalesOpen(base.released)) return { ...base, controlledApproved: undefined, controlledAccounts: undefined };
  const { productionTestingEnabled } = await import("./productionTesting.server");
  if (!(await productionTestingEnabled())) return { ...base, controlledApproved: undefined, controlledAccounts: undefined };
  return { ...base, controlledApproved: "true", controlledAccounts: await loadControlledTestAccountList() };
}

/**
 * The sentence a refused buyer reads. Two approved test accounts are told the real reason (the Owner's testing
 * switch is off) so they know what to do; everyone else reads only that real payments are not open. Opens nothing.
 */
export async function liveSalesClosedMessage(parties: { buyerId: string; sellerId: string }): Promise<string> {
  try { if (bothControlledTesters(await loadControlledTestAccountList(), parties)) return productionTestRefusal("disabled"); } catch { /* fall through */ }
  return LIVE_SALES_CLOSED_MESSAGE;
}
