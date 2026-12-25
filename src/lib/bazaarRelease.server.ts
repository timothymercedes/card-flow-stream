/**
 * PB Bazaar real payments are opened and closed by the Owner in the database (release-candidates/bazaar-live-payments).
 * The server only reads the switch. Anything but a clear "yes" is "no": a missing step, an error or an unknown answer
 * keeps real PB Bazaar checkout closed, and nothing falls back to test payments.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { bazaarCheckoutGate } from "./bazaarCheckout";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

export async function bazaarLiveReleased(): Promise<boolean> {
  try {
    const { data, error } = await (supabaseAdmin.rpc as unknown as Rpc)("bazaar_live_payments_enabled");
    return !error && data === true;
  } catch { return false; }
}

/** The payment account PB Bazaar uses at the address of this request, and whether checkout may start there. */
export async function bazaarCheckoutStatus(): Promise<{ environment: "sandbox" | "live"; open: boolean } | { environment: null; open: false }> {
  const { currentPaymentMode } = await import("./paymentClients.server");
  let mode: "test" | "live";
  try { mode = currentPaymentMode(); } catch { return { environment: null, open: false }; }
  return bazaarCheckoutGate(mode, mode === "live" ? await bazaarLiveReleased() : false);
}
