export function paymentState(paymentStatus: string): "paid" | "pending" {
  return paymentStatus === "paid" || paymentStatus === "no_payment_required" ? "paid" : "pending";
}

/** Account, session and environment changes invalidate any previous displayed result immediately. */
export function checkoutConfirmationKey(userId: string | null, sessionId: string | undefined, test: boolean): string {
  return JSON.stringify([userId, sessionId ?? null, test]);
}
export function currentCheckoutMessage(result: { key: string; message: string } | null, key: string): string {
  return result?.key === key ? result.message : "Checking payment…";
}

export function paymentEnvironment(token: string | undefined): "sandbox" | "live" {
  if (token?.startsWith("pk_test_")) return "sandbox";
  if (token?.startsWith("pk_live_")) return "live";
  throw new Error("Complete Stripe go-live before accepting payments.");
}

/** Browser mode comes from the server's host/key check, not a duplicate build-time key. */
export function checkoutEnvironmentForStatus(status: { environment: "test" | "live"; ready: boolean } | null): "sandbox" | "live" | null {
  return status?.ready ? (status.environment === "test" ? "sandbox" : "live") : null;
}

/** Test payments write order payment fields only in the separate team test copy (see teamTestEnvironment.ts). */
export function mayPersistMarketplacePayment(environment: "sandbox" | "live", teamTest = false): boolean {
  return environment === "live" || teamTest === true;
}

/** The order ids a purchase payment names (at most 50, well-formed only); a malformed list names none. */
export function purchaseOrderIds(metadata: Record<string, string> | null | undefined): string[] {
  const ids = [...new Set((metadata?.["order_ids"] ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  return ids.length <= 50 && ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) ? ids : [];
}

/**
 * A payment confirmation is shown only to the member who paid: the payment's own labels and the payment
 * account it was made from must both name the caller. The account is read directly (never through Stripe's
 * search, which lags behind for a brand-new account and wrongly refused first-time buyers).
 */
export function checkoutSessionOwnedBy(
  session: { metadata?: Record<string, string> | null; customer?: unknown },
  userId: string,
): boolean {
  if (!userId) return false;
  const md = session.metadata ?? {};
  if (md["userId"] !== userId && md["buyer_id"] !== userId) return false;
  const c = session.customer as { deleted?: unknown; metadata?: Record<string, string> | null } | string | null | undefined;
  if (!c || typeof c === "string" || c.deleted) return false;
  const current = c.metadata?.["userId"], legacy = c.metadata?.["user_id"];
  return (current === userId || legacy === userId)
    && (!current || current === userId) && (!legacy || legacy === userId);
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

/**
 * Controlled live-money testing: real Marketplace checkout for named test accounts only, while
 * real seller sales stay closed to everyone else. It needs BOTH the Owner's approval setting
 * LIVE_CONTROLLED_TESTING_APPROVED exactly "true" and the account list, which the Owner and Admins keep in
 * the portal (live_test_accounts, read by controlledSalesSettings; the old list setting is no longer read). The buyer AND the seller must both be on the list and be different
 * accounts. Anything missing or malformed means closed.
 */
export const CONTROLLED_TEST_APPROVAL_SETTING = "LIVE_CONTROLLED_TESTING_APPROVED";
export const CONTROLLED_TEST_ACCOUNTS_SETTING = "LIVE_CONTROLLED_TEST_ACCOUNTS";
export const CONTROLLED_TEST_CAP_SETTING = "LIVE_CONTROLLED_TEST_MAX_CENTS";
export const CONTROLLED_TEST_DEFAULT_CAP_CENTS = 2500;
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type LiveSalesAccess = "open" | "controlled" | "closed";

export function controlledTestAccounts(list: string | undefined): string[] {
  return [...new Set((list ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => ACCOUNT_ID.test(x)))];
}
export function liveSalesAccess(
  settings: { released: string | undefined; controlledApproved: string | undefined; controlledAccounts: string | undefined },
  parties: { buyerId: string; sellerId: string },
): LiveSalesAccess {
  if (liveSellerSalesOpen(settings.released)) return "open";
  if (settings.controlledApproved !== "true") return "closed";
  const ids = controlledTestAccounts(settings.controlledAccounts);
  const buyer = parties.buyerId.toLowerCase(), seller = parties.sellerId.toLowerCase();
  if (buyer === seller) return "closed";
  return ids.includes(buyer) && ids.includes(seller) ? "controlled" : "closed";
}
/** True when both people are different accounts on the Owner's production-testing list. */
export function bothControlledTesters(accounts: string | undefined, parties: { buyerId: string; sellerId: string }): boolean {
  const ids = controlledTestAccounts(accounts);
  const buyer = parties.buyerId.toLowerCase(), seller = parties.sellerId.toLowerCase();
  return buyer !== seller && ids.includes(buyer) && ids.includes(seller);
}
/** Largest single controlled test payment, in cents. Default $25; a setting may move it between $0.50 and $100. */
export function controlledTestCapCents(setting: string | undefined): number {
  const n = Number(setting);
  return setting && /^\d+$/.test(setting) && n >= 50 && n <= 10000 ? n : CONTROLLED_TEST_DEFAULT_CAP_CENTS;
}
export function liveSalesSettings(env: Record<string, string | undefined>) {
  return { released: env["LIVE_SELLER_SALES_RELEASED"], controlledApproved: env[CONTROLLED_TEST_APPROVAL_SETTING], controlledAccounts: env[CONTROLLED_TEST_ACCOUNTS_SETTING] };
}

/** A refund counts as complete only once Stripe reports it succeeded. */
export function refundConfirmed(status: string | null | undefined): boolean {
  return status === "succeeded";
}

/** In-flight money must be reconciled before an order is closed; never pretend processing means unpaid. */
export function cancellationPaymentProblem(status: string | null | undefined): string | null {
  return ['processing','authorized'].includes(status ?? '') ? 'This payment must be reconciled before the order can be cancelled.' : null;
}
