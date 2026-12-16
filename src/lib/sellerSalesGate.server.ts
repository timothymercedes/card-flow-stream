/**
 * Seller-sales lock, in one place.
 *
 * Real seller sales open only with the Owner's setting LIVE_SELLER_SALES_RELEASED = "true" (unchanged).
 * Separately, the Owner authorized (Dec 12 2026) live-show charges and offer holds as TEST transactions on
 * isolated data only: payment mode must be test AND the records must not be the app's. The main preview shares the
 * app's records, so it stays closed there; the published site is never test mode, so it still needs the setting.
 */
import { LIVE_SALES_CLOSED_MESSAGE, liveSellerSalesOpen } from "./paymentConfirmation";
import { isProductionBackend } from "./paymentMode";
import { currentPaymentMode } from "./paymentClients.server";

/** Pure rule, exported for tests. `mode` is null when the payment mode cannot be determined. */
export function sellerSalesOpen(input: { released: string | undefined; mode: "test" | "live" | null; backendUrl: string | undefined }): boolean {
  if (input.mode === "live") return liveSellerSalesOpen(input.released);
  if (input.mode === "test") return !!input.backendUrl && !isProductionBackend(input.backendUrl);
  return false;
}

function modeOrNull(): "test" | "live" | null {
  try { return currentPaymentMode(); } catch { return null; }
}

export function sellerSalesOpenHere(): boolean {
  return sellerSalesOpen({ released: process.env["LIVE_SELLER_SALES_RELEASED"], mode: modeOrNull(), backendUrl: process.env["SUPABASE_URL"] });
}

export function assertSellerSalesOpenHere(): void {
  if (!sellerSalesOpenHere()) throw new Error(LIVE_SALES_CLOSED_MESSAGE);
}

/** Test payments use the test seller accounts; real payments use the real ones. Never mixed. */
export function sellerAccountTable(): "stripe_accounts" | "stripe_test_accounts" {
  return modeOrNull() === "test" ? "stripe_test_accounts" : "stripe_accounts";
}
