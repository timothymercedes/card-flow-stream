// Stripe adapters for the withdrawal fee (prepared Dec 31 2026; NOT CONNECTED: nothing in the app constructs these).
// Built only on operations Stripe documents:
//   standard 1%  -> Account Debits (docs.stripe.com/connect/account-debits): a Transfer made on the connected account
//                   with the platform as destination. Stripe states it costs extra and needs the connected account's
//                   legally binding consent. There is no payout-level application fee for standard payouts.
//   instant 2%   -> the platform pricing tool (docs.stripe.com/connect/instant-payouts): Stripe itself takes the fee
//                   with the instant payout and reports it on the payout. This code never adds a debit on top.
// Unconfirmed for PullBid Live's account and therefore never assumed here: contract rates, whether charges stack, and
// what Stripe keeps when a payout fails or is returned. Stripe's own cost is never recorded from an estimate.
import type { CollectorAnswer, FeeCollector } from "./withdrawalFeeWorkflow";

export type InstantDestination = { destination: string; netAvailableCents: number | null };
export type SellerBalance = { availableCents: number; pendingCents: number; instantAvailableCents: number; instant: InstantDestination[] };
export type PayoutFeeReport = { method: string; status: string; applicationFeeId: string | null; applicationFeeCents: number | null; applicationFeeRefundedCents: number | null };
/** The only Stripe operations the fee uses. Tests pass a made-up one; `stripeFeePort` maps it to the real SDK. */
export interface StripeFeePort {
  balance(account: string): Promise<SellerBalance>;
  /** A fee debit or return already made under this key (looked up by transfer group), so a late retry never repeats it. */
  findTransfer(side: "debit" | "credit", account: string, key: string): Promise<{ id: string; cents: number } | null>;
  debitAccount(i: { account: string; cents: number; key: string; requestId: string }): Promise<{ id: string }>;
  creditAccount(i: { account: string; cents: number; key: string; requestId: string }): Promise<{ id: string }>;
  payoutFee(account: string, payoutId: string): Promise<PayoutFeeReport>;
  instantDestinations(account: string): Promise<string[]>;
}

const whole = (c: number) => Number.isSafeInteger(c) && c > 0;
const refusedByStripe = (e: unknown): string | null => {
  const code = (e as { code?: string; raw?: { code?: string } } | null)?.raw?.code ?? (e as { code?: string } | null)?.code;
  return code === "balance_insufficient" || code === "insufficient_funds" ? "insufficient_available_balance" : null;
};

export type DebitConsent = { /** The debit authorization version this seller explicitly accepted, or null. */ accepted(sellerId: string): Promise<string | null>; /** The version the current fee policy requires. */ required: string };

/**
 * Standard withdrawal fee by account debit. Refuses unless the seller accepted the exact debit authorization version,
 * and unless the seller's AVAILABLE Stripe balance already covers the fee, so a debit can never make the balance
 * negative or reach the seller's bank. A refusal takes nothing; the workflow then raises it to the Owner.
 */
export function accountDebitCollector(port: StripeFeePort, consent: DebitConsent): FeeCollector {
  return {
    method: "stripe_account_debit",
    async collect(i): Promise<CollectorAnswer> {
      if (!whole(i.cents) || i.currency !== "usd") return { status: "refused", reason: "invalid_amount" };
      if (!consent.required || (await consent.accepted(i.sellerId)) !== consent.required) return { status: "refused", reason: "no_debit_consent" };
      const had = await port.findTransfer("debit", i.account, i.idempotencyKey);
      if (had) return had.cents === i.cents ? { status: "succeeded", ref: had.id } : { status: "refused", reason: "existing_debit_differs" };
      const b = await port.balance(i.account);
      if (b.availableCents < i.cents) return { status: "refused", reason: "insufficient_available_balance" };
      try { const t = await port.debitAccount({ account: i.account, cents: i.cents, key: i.idempotencyKey, requestId: i.requestId }); return { status: "succeeded", ref: t.id }; }
      catch (e) { const r = refusedByStripe(e); if (r) return { status: "refused", reason: r }; throw e; }
    },
    async refund(i): Promise<CollectorAnswer> {
      if (!whole(i.cents) || i.currency !== "usd") return { status: "refused", reason: "invalid_amount" };
      const had = await port.findTransfer("credit", i.account, i.idempotencyKey);
      if (had) return had.cents === i.cents ? { status: "succeeded", ref: had.id } : { status: "refused", reason: "existing_return_differs" };
      const t = await port.creditAccount({ account: i.account, cents: i.cents, key: i.idempotencyKey, requestId: i.requestId });
      return { status: "succeeded", ref: t.id };
    },
  };
}

/**
 * Instant withdrawal fee through Stripe's own platform pricing. It never moves money: it confirms that the fee Stripe
 * reports on the instant payout is exactly the fee the seller accepted, and uses Stripe's fee id as the proof.
 * A missing or different fee is refused and raised to the Owner; it is never topped up with a debit (no double charge).
 */
export function nativeInstantCollector(port: StripeFeePort): FeeCollector {
  const report = async (i: { account: string; payoutId?: string }) => (i.payoutId ? port.payoutFee(i.account, i.payoutId) : null);
  return {
    method: "stripe_instant_platform_pricing",
    async collect(i): Promise<CollectorAnswer> {
      const p = await report(i);
      if (!p) return { status: "refused", reason: "payout_unknown" };
      if (p.method !== "instant") return { status: "refused", reason: "payout_not_instant" };
      if (!p.applicationFeeId || p.applicationFeeCents === null) return { status: "refused", reason: "no_fee_reported_by_stripe" };
      if (p.applicationFeeCents !== i.cents) return { status: "refused", reason: `stripe_fee_differs:${p.applicationFeeCents}` };
      return { status: "succeeded", ref: p.applicationFeeId };
    },
    async refund(i): Promise<CollectorAnswer> {
      const p = await report(i);
      if (!p?.applicationFeeId) return { status: "refused", reason: "payout_unknown" };
      // Whether Stripe returns its instant fee when a payout fails is not confirmed for this account: only Stripe's own record counts.
      if ((p.applicationFeeRefundedCents ?? 0) >= i.cents) return { status: "succeeded", ref: `${p.applicationFeeId}:refunded` };
      return { status: "refused", reason: "fee_not_returned_by_stripe" };
    },
  };
}

/** Before a net standard payout is sent: the fee must still be sitting in the seller's available Stripe balance. */
export async function standardFeeReserved(port: StripeFeePort, account: string, grossCents: number): Promise<{ ok: true } | { ok: false; reason: "insufficient_available_balance"; availableCents: number }> {
  const b = await port.balance(account);
  return b.availableCents >= grossCents ? { ok: true } : { ok: false, reason: "insufficient_available_balance", availableCents: b.availableCents };
}

export type InstantQuote =
  | { eligible: true; destination: string; sendCents: number; feeCents: number; /** Stripe's own fee on the whole instant balance, to compare with the policy rate before anything is sent. */ stripeFeeOnAllCents: number; policyFeeOnAllCents: number; rateMatches: boolean }
  | { eligible: false; reason: "no_instant_destination" | "no_native_pricing" | "amount_above_instant_balance" | "nothing_left" };
/**
 * What an instant withdrawal would be, from Stripe's own figures. Eligible only when the seller has an instant-capable
 * destination, Stripe reports a net amount for it (the pricing tool is on), and the request fits the instant balance.
 * `rateMatches` is false when Stripe's configured fee is not the policy's: the caller must then refuse, not adjust.
 */
export async function instantQuote(port: StripeFeePort, account: string, grossCents: number, feeCents: number, policyFeeFor: (cents: number) => number): Promise<InstantQuote> {
  const [b, capable] = await Promise.all([port.balance(account), port.instantDestinations(account)]);
  const d = b.instant.find((x) => capable.includes(x.destination));
  if (!d) return { eligible: false, reason: "no_instant_destination" };
  if (d.netAvailableCents === null) return { eligible: false, reason: "no_native_pricing" };
  if (grossCents > b.instantAvailableCents) return { eligible: false, reason: "amount_above_instant_balance" };
  if (grossCents - feeCents <= 0) return { eligible: false, reason: "nothing_left" };
  const stripeFeeOnAllCents = b.instantAvailableCents - d.netAvailableCents, policyFeeOnAllCents = policyFeeFor(b.instantAvailableCents);
  return { eligible: true, destination: d.destination, sendCents: grossCents - feeCents, feeCents, stripeFeeOnAllCents, policyFeeOnAllCents, rateMatches: stripeFeeOnAllCents === policyFeeOnAllCents };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The real mapping onto Stripe's SDK. Unused by the app until the Owner approves activation. */
export function stripeFeePort(stripe: any, platformAccountId: string): StripeFeePort {
  const usd = (list: any[] | undefined) => (list ?? []).filter((x) => x.currency === "usd").reduce((a: number, x: any) => a + Number(x.amount ?? 0), 0);
  const meta = (requestId: string) => ({ payout_request_id: requestId, purpose: "withdrawal_fee" });
  return {
    async balance(account) {
      const b = await stripe.balance.retrieve({ expand: ["instant_available.net_available"] }, { stripeAccount: account });
      const ia = (b.instant_available ?? []).filter((x: any) => x.currency === "usd");
      return { availableCents: usd(b.available), pendingCents: usd(b.pending), instantAvailableCents: usd(ia), instant: ia.flatMap((x: any) => (x.net_available ?? []).map((n: any) => ({ destination: String(n.destination), netAvailableCents: Number.isSafeInteger(n.amount) ? Number(n.amount) : null }))) };
    },
    async findTransfer(side, account, key) {
      const r = side === "debit" ? await stripe.transfers.list({ transfer_group: key, limit: 1 }, { stripeAccount: account }) : await stripe.transfers.list({ transfer_group: key, destination: account, limit: 1 });
      const t = r?.data?.[0]; return t ? { id: String(t.id), cents: Number(t.amount) } : null;
    },
    async debitAccount(i) { const t = await stripe.transfers.create({ amount: i.cents, currency: "usd", destination: platformAccountId, transfer_group: i.key, metadata: meta(i.requestId) }, { stripeAccount: i.account, idempotencyKey: i.key }); return { id: String(t.id) }; },
    async creditAccount(i) { const t = await stripe.transfers.create({ amount: i.cents, currency: "usd", destination: i.account, transfer_group: i.key, metadata: meta(i.requestId) }, { idempotencyKey: i.key }); return { id: String(t.id) }; },
    async payoutFee(account, payoutId) {
      const p = await stripe.payouts.retrieve(payoutId, {}, { stripeAccount: account });
      const id = typeof p.application_fee === "string" ? p.application_fee : p.application_fee?.id ?? null;
      const fee = id ? await stripe.applicationFees.retrieve(id) : null;
      return { method: String(p.method), status: String(p.status), applicationFeeId: id, applicationFeeCents: Number.isSafeInteger(p.application_fee_amount) ? Number(p.application_fee_amount) : null, applicationFeeRefundedCents: fee ? Number(fee.amount_refunded ?? 0) : null };
    },
    async instantDestinations(account) {
      const r = await stripe.accounts.listExternalAccounts(account, { limit: 100 });
      return (r?.data ?? []).filter((x: any) => Array.isArray(x.available_payout_methods) && x.available_payout_methods.includes("instant")).map((x: any) => String(x.id));
    },
  };
}
