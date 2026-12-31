/**
 * Seller withdrawal sending: pure rules, no server imports.
 *
 * How sellers are paid: buyers' payments are destination charges, so a seller's share is already in the seller's own
 * provider balance when the sale is charged. A withdrawal is therefore a BANK PAYOUT from that balance; a platform
 * transfer would pay the seller a second time and is never made here.
 */
import { isProductionBackend } from "./paymentMode";

export const WITHDRAWAL_SENDER_SETTING = "LIVE_WITHDRAWAL_SENDER_RELEASED";

export type WithdrawalSenderScope = "all" | "testers" | "off";
/**
 * Who the sender may pay. Real bank payouts need the Owner's setting: exactly "true" pays every seller, exactly
 * "testers" pays only the Owner's designated production-test accounts while production testing is switched on.
 * Test payouts need test mode on records that are not the app's. Anything else, or an unknown mode, is off.
 */
export function withdrawalSenderScope(input: { released: string | undefined; mode: "test" | "live" | null; backendUrl: string | undefined }): WithdrawalSenderScope {
  if (input.mode === "live") return input.released === "true" ? "all" : input.released === "testers" ? "testers" : "off";
  if (input.mode === "test") return !!input.backendUrl && !isProductionBackend(input.backendUrl) ? "all" : "off";
  return "off";
}
export function withdrawalSenderOpen(input: { released: string | undefined; mode: "test" | "live" | null; backendUrl: string | undefined }): boolean {
  return withdrawalSenderScope(input) !== "off";
}
/** In tester-only sending, a withdrawal is paid only for a seller on the designated list; an empty or missing list pays nobody. */
export function sellerMaySendNow(onlySellers: ReadonlySet<string> | null | undefined, sellerId: string): boolean {
  return onlySellers == null || onlySellers.has(sellerId);
}

/** Members may ask for a withdrawal on the published site (recorded as before) or on isolated test records; never on a preview of the app's records. */
export function withdrawalRequestsOpen(input: { mode: "test" | "live" | null; backendUrl: string | undefined }): boolean {
  if (input.mode === "live") return true;
  if (input.mode === "test") return !!input.backendUrl && !isProductionBackend(input.backendUrl);
  return false;
}

export type ProviderAccount = {
  id: string;
  payouts_enabled?: boolean | null;
  metadata?: Record<string, string> | null;
  settings?: { payouts?: { schedule?: { interval?: string | null } | null } | null } | null;
  external_accounts?: { data?: Array<{ id: string; object?: string; last4?: string | null; currency?: string | null; default_for_currency?: boolean | null }> } | null;
};
export type DestinationDecision =
  | { ok: true; destination: string; last4: string | null }
  | { ok: false; reason: "not_owner" | "payouts_not_enabled" | "payout_schedule_not_manual" | "no_bank_destination"; alert: boolean };

/**
 * The payout destination is the seller's own default bank destination on the seller's own account, and the account
 * must pay out only when PullBid Live asks (manual schedule); otherwise the provider pays the whole balance by itself
 * and the release rules would not apply.
 */
export function chooseDestination(account: ProviderAccount, sellerId: string, expectedAccountId: string): DestinationDecision {
  if (account.id !== expectedAccountId || account.metadata?.["seller_id"] !== sellerId) return { ok: false, reason: "not_owner", alert: true };
  if (account.payouts_enabled !== true) return { ok: false, reason: "payouts_not_enabled", alert: false };
  if (account.settings?.payouts?.schedule?.interval !== "manual") return { ok: false, reason: "payout_schedule_not_manual", alert: true };
  const dest = (account.external_accounts?.data ?? []).find((e) => e.default_for_currency === true && e.currency === "usd" && /^(ba|card)_[A-Za-z0-9]+$/.test(e.id));
  if (!dest) return { ok: false, reason: "no_bank_destination", alert: false };
  return { ok: true, destination: dest.id, last4: dest.last4 ?? null };
}

type Money = Array<{ amount: number; currency: string }> | null | undefined;
const usd = (m: Money) => (m ?? []).filter((x) => x.currency === "usd").reduce((s, x) => s + x.amount, 0);
/** "ok" to send now, "wait" while the provider is still settling the funds, "short" when the provider balance cannot cover it at all. */
export function providerBalanceDecision(balance: { available?: Money; pending?: Money }, amountCents: number): "ok" | "wait" | "short" {
  const available = usd(balance.available);
  if (available >= amountCents) return "ok";
  return available + Math.max(0, usd(balance.pending)) >= amountCents ? "wait" : "short";
}

/**
 * A clear refusal means the provider did not create a payout. Everything else (timeout, outage, a retry key still in
 * flight, rate limit, credential trouble) decides nothing: the payout may exist, so the next attempt looks for it first.
 */
export function classifyProviderError(e: unknown): { kind: "refused" | "uncertain"; message: string } {
  const err = (e && typeof e === "object" ? e : {}) as { type?: string; code?: string; message?: string; statusCode?: number };
  const message = String(err.code ? `${err.code}: ${err.message ?? ""}` : err.message ?? "unknown error").slice(0, 280);
  const refused = err.type === "StripeInvalidRequestError" && (err.statusCode === 400 || err.statusCode === 402 || err.statusCode === 404);
  return { kind: refused ? "refused" : "uncertain", message };
}

/** The provider's refusal when the platform itself must confirm bank payouts in its own dashboard. No seller can fix it. */
export const PLATFORM_PAYOUT_BLOCK = "cannot_create_connect_standard_payouts_through_api";
/** After such a refusal other withdrawals wait this long before one is tried again, so they are not all refused in turn. */
export const PLATFORM_BLOCK_WINDOW_MS = 30 * 60 * 1000;
export const isPlatformPayoutBlock = (reason: string | null | undefined) => !!reason && reason.includes(PLATFORM_PAYOUT_BLOCK);

/** What a seller reads under a withdrawal that was not sent. The stored provider text stays in the record for staff. */
export function withdrawalFailureText(reason: string | null | undefined): string | null {
  if (!reason) return null;
  if (isPlatformPayoutBlock(reason)) return "Not sent. PullBid Live must confirm bank payouts with its payment provider before withdrawals can go out. Your money is still in your balance and you can request it again once this is confirmed.";
  if (/fully refunded/i.test(reason)) return "Not sent. The order behind this request was refunded, so nothing left your balance.";
  return "Not sent. Nothing left your balance. You can request it again.";
}

export const WITHDRAWAL_NEEDS_VERIFICATION = "Finish payout identity verification in Bank & Stripe Express before requesting a withdrawal. Nothing was requested.";
export const WITHDRAWAL_TEST_COPY_REFUSAL = "Withdrawals cannot be requested on this test copy: test payout accounts are kept apart from real ones, and the withdrawal rule reads only real payout accounts. Nothing was requested.";
/** The reason a member reads when the database refuses a withdrawal request. Other refusals keep their own wording. */
export function withdrawalRefusalText(databaseMessage: string | null | undefined, outsideProduction: boolean): string {
  const m = String(databaseMessage ?? "");
  if (/identity verification required/i.test(m)) return outsideProduction ? WITHDRAWAL_TEST_COPY_REFUSAL : WITHDRAWAL_NEEDS_VERIFICATION;
  return m;
}

export const isRequestId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** What a seller sees. "Paid" appears only once the bank payout is confirmed. */
export function withdrawalLabel(status: string, sendingState: string | null | undefined): string {
  if (sendingState === "paid" && status === "completed") return "Paid to your bank";
  if (sendingState === "returned") return "Returned by your bank";
  if (sendingState === "submitted") return "On its way to your bank";
  if (sendingState === "sending") return "Being sent";
  if (sendingState === "needs_review") return "Under review";
  if (status === "requested") return "Requested";
  if (status === "processing") return "In progress";
  if (status === "completed") return "Completed";
  if (status === "failed") return "Not sent";
  return status === "canceled" ? "Cancelled" : status;
}
