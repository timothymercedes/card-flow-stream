export function paymentState(paymentStatus: string): "paid" | "pending" {
  return paymentStatus === "paid" || paymentStatus === "no_payment_required" ? "paid" : "pending";
}

export function paymentEnvironment(token: string | undefined): "sandbox" | "live" {
  if (token?.startsWith("pk_test_")) return "sandbox";
  if (token?.startsWith("pk_live_")) return "live";
  throw new Error("Complete Stripe go-live before accepting payments.");
}

export function mayPersistMarketplacePayment(environment: "sandbox" | "live"): boolean {
  return environment === "live";
}

/**
 * Real seller sales (Marketplace checkout, live-show wins and offers) stay closed until the
 * owner releases them with the server setting LIVE_SELLER_SALES_RELEASED=true. Anything else,
 * including a missing value, means closed.
 */
export const LIVE_SALES_CLOSED_MESSAGE = "Real payments are not open yet. No charge was made.";
export function liveSellerSalesOpen(flag: string | undefined): boolean {
  return flag === "true";
}
export function assertLiveSellerSalesOpen(flag: string | undefined): void {
  if (!liveSellerSalesOpen(flag)) throw new Error(LIVE_SALES_CLOSED_MESSAGE);
}

/** A refund counts as complete only once Stripe reports it succeeded. */
export function refundConfirmed(status: string | null | undefined): boolean {
  return status === "succeeded";
}
