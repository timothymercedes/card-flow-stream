/**
 * Stripe TEST notices arrive from two separate destinations, each with its own signing secret:
 *  - "platform": payments on the Owner's own account (checkout, payment, refund, dispute);
 *  - "connected": seller accounts (account state, capabilities, bank payouts).
 * The secret that verifies a notice says which destination sent it, and the notice must then look like one that
 * destination can send. A payment notice signed with the seller-account secret (or the reverse) is refused.
 */
export const TEST_PLATFORM_SECRET_SETTING = "STRIPE_TEST_PLATFORM_WEBHOOK_SECRET";
export const TEST_CONNECTED_SECRET_SETTING = "STRIPE_TEST_WEBHOOK_SECRET";
export type TestNoticeSource = "platform" | "connected";

/** Events to select in Stripe (test mode) for each destination of a team test copy. */
export const PLATFORM_TEST_EVENTS = [
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
  "checkout.session.expired", "payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.canceled",
  "charge.refunded", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
  // PB Bazaar confirms a refund, and refund recovery notices a failed one, from these.
  "refund.created", "refund.updated", "refund.failed",
] as const;
export const CONNECTED_TEST_EVENTS = [
  "account.updated", "capability.updated", "payout.paid", "payout.failed", "payout.canceled", "payout.updated",
] as const;

export type TestSecret = { source: TestNoticeSource; secret: string };
/** The signing secrets set here. The same value under both names cannot tell the two destinations apart, so it counts as none. */
export function configuredTestSecrets(env: Record<string, string | undefined>): TestSecret[] {
  const platform = (env[TEST_PLATFORM_SECRET_SETTING] ?? "").trim();
  const connected = (env[TEST_CONNECTED_SECRET_SETTING] ?? "").trim();
  if (platform && connected && platform === connected) return [];
  const out: TestSecret[] = [];
  if (platform) out.push({ source: "platform", secret: platform });
  if (connected) out.push({ source: "connected", secret: connected });
  return out;
}

export type NoticeDecision =
  | { action: "payment" | "payout" | "seller_account" }
  | { action: "ignore"; reason: string }
  | { action: "refuse"; reason: string };

const SELLER_ACCOUNT_ID = /^acct_[A-Za-z0-9]+$/;
const isSellerState = (type: string) => type === "account.updated" || type === "capability.updated";

/** What a verified test notice may do, given the destination its signature proves. */
export function decideTestNotice(source: TestNoticeSource, event: { type: string; account?: string | null }): NoticeDecision {
  const account = typeof event.account === "string" && event.account ? event.account : null;
  if (source === "connected") {
    if (!account || !SELLER_ACCOUNT_ID.test(account)) return { action: "refuse", reason: "not a seller-account notice" };
    if (isSellerState(event.type)) return { action: "seller_account" };
    if (event.type.startsWith("payout.")) return { action: "payout" };
    return { action: "ignore", reason: "connected account event" };
  }
  if (account) return { action: "refuse", reason: "seller-account notice on the payment secret" };
  // The Owner's own account state and its own bank payouts are not a seller's and not a purchase.
  if (isSellerState(event.type) || event.type.startsWith("payout.")) return { action: "ignore", reason: "platform account event" };
  return { action: "payment" };
}
