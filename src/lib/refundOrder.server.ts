/**
 * Refund after a seller was already paid (Separate Charges and Transfers), server only.
 * Order of work: 1) read what was really transferred, 2) reverse the seller's share,
 * 3) confirm the reversal with Stripe, 4) refund the buyer, 5) report "refunded" only once
 * Stripe confirms. A failed reversal leaves the buyer refund pending, records the seller's
 * debt and flags the case for staff. This file never creates a transfer or a payout.
 * Not called by the live app: real checkout keeps its current charge model until cutover.
 */
import { refundConfirmed } from "@/lib/paymentConfirmation";
import { nextRefundCheckAt } from "@/lib/refundRecovery";
import { buyerRefundIdempotencyKey, planRefund, refundCaseKey, reserveProtected, reversalIdempotencyKey, type RefundEnvironment, type TransferState } from "@/lib/refundOrder";

type Opts = { idempotencyKey?: string };
type StripeRefund = { id: string; status?: string | null; amount: number; metadata?: Record<string, string> | null };
type StripeTransfer = { id: string; amount: number; amount_reversed: number; created: number; source_transaction?: unknown; destination?: unknown };
type StripeCharge = { id: string; amount: number; amount_refunded: number; livemode: boolean; transfer_group?: string | null };
/** The few Stripe calls this flow is allowed to make. */
export interface RefundStripe {
  paymentIntents: { retrieve(id: string): Promise<{ id: string; livemode: boolean; latest_charge?: unknown; transfer_group?: string | null }> };
  charges: { retrieve(id: string): Promise<StripeCharge> };
  transfers: {
    list(p: { transfer_group: string; limit: number }): Promise<{ data: StripeTransfer[]; has_more: boolean }>;
    createReversal(id: string, p: { amount: number; metadata?: Record<string, string> }, o?: Opts): Promise<{ id: string; amount: number }>;
  };
  refunds: {
    list(p: { charge: string; limit: number }): Promise<{ data: StripeRefund[]; has_more: boolean }>;
    create(p: { payment_intent: string; amount: number; reason?: "requested_by_customer"; metadata?: Record<string, string> }, o?: Opts): Promise<StripeRefund>;
    retrieve(id: string): Promise<StripeRefund>;
  };
  /** Optional: lets the flow notice a seller balance that went below zero. */
  balance?: { retrieve(p: Record<string, never>, o: { stripeAccount: string }): Promise<{ available: { amount: number; currency: string }[]; pending: { amount: number; currency: string }[] }> };
}

/** "refund_failed": Stripe accepted the buyer refund and later failed it; the buyer is not refunded. */
export type RefundCaseStatus = "refunded" | "refund_pending" | "pending_seller_recovery" | "refund_failed";
export type RefundCase = {
  caseKey: string; orderId: string; sellerId: string; environment: RefundEnvironment;
  status: RefundCaseStatus; refundCents: number;
  /** Seller money taken back for this case so far. */
  reversedCents: number;
  /** Seller money that could not be taken back; the buyer refund waits on it. */
  sellerDebtCents: number;
  /** Stripe let the take-back push the seller's Stripe balance below zero by this much. */
  sellerNegativeBalanceCents: number;
  /** A review reason that a successful refund must not clear. */
  keepReview: boolean;
  needsAdminReview: boolean; reviewReason: string | null; refundId: string | null;
  events: { at: string; type: string; detail: string }[];
  /** Buyer refunds sent for this case so far (late-failure recovery; see refundRecovery.server.ts). */
  refundAttempts?: number;
  /** How often a confirmed refund has been re-read, and when it is read next (null: not scheduled). */
  recheckCount?: number; nextCheckAt?: string | null; lastCheckedAt?: string | null;
  /** Stripe cannot deliver this refund; staff must refund another way. */
  manualRefundRequired?: boolean;
};
/** Where cases are kept. The database version waits on owner approval of its table. */
export interface RefundCaseStore { load(caseKey: string): Promise<RefundCase | null>; save(c: RefundCase): Promise<void> }

export type RefundInput = {
  environment: RefundEnvironment; caseKey: string; orderId: string; sellerId: string; paymentIntentId: string;
  /** Omit to refund everything not yet refunded. */
  refundCents?: number;
  /** The seller's Stripe account; a transfer to anyone else stops the refund for review. */
  sellerAccountId?: string;
  /** When given, the 5% reserve is checked against what was released. */
  sellerNetCents?: number;
  /** True when the database gives sellers the whole order (payout_tier_pct(0) = 100); the 95% review flag then does not apply. */
  fullRelease?: boolean;
};

const errorCode = (e: unknown): string => {
  const x = e as { code?: string; raw?: { code?: string }; type?: string };
  return String(x?.code ?? x?.raw?.code ?? x?.type ?? "stripe_error").slice(0, 60);
};
const idOf = (v: unknown): string => (typeof v === "string" ? v : String((v as { id?: string } | null)?.id ?? ""));

export async function refundWithReversalFirst(stripe: RefundStripe, store: RefundCaseStore, input: RefundInput): Promise<RefundCase> {
  const caseKey = refundCaseKey(input.caseKey);
  const prior = await store.load(caseKey);
  if (prior && (prior.orderId !== input.orderId || prior.sellerId !== input.sellerId || prior.environment !== input.environment)) throw new Error("Refund case belongs to another order");
  const c: RefundCase = prior ?? {
    caseKey, orderId: input.orderId, sellerId: input.sellerId, environment: input.environment, status: "refund_pending",
    refundCents: 0, reversedCents: 0, sellerDebtCents: 0, sellerNegativeBalanceCents: 0, keepReview: false, needsAdminReview: false, reviewReason: null, refundId: null, events: [],
  };
  const note = (type: string, detail: string) => { c.events.push({ at: new Date().toISOString(), type, detail }); };
  const finish = async (status: RefundCaseStatus) => { c.status = status; await store.save(c); return c; };
  const review = (reason: string) => { c.needsAdminReview = true; c.reviewReason = reason; note("admin_review_flagged", reason); };

  const pi = await stripe.paymentIntents.retrieve(input.paymentIntentId);
  const charge = await stripe.charges.retrieve(idOf(pi.latest_charge));
  const wantLive = input.environment === "live";
  if (pi.livemode !== wantLive || charge.livemode !== wantLive) throw new Error("Payment does not belong to this environment");

  // 0. Has this case's buyer refund already been sent? Then never plan or reverse again.
  const refunds = await stripe.refunds.list({ charge: charge.id, limit: 100 });
  if (refunds.has_more) throw new Error("Too many refunds to verify; needs staff review");
  const settle = async (r: StripeRefund) => {
    c.refundId = r.id; c.refundCents = r.amount; c.refundAttempts = Math.max(c.refundAttempts ?? 0, mine.length, 1);
    if (refundConfirmed(r.status)) { c.sellerDebtCents = 0; c.nextCheckAt = nextRefundCheckAt({ status: "refunded", recheckCount: c.recheckCount ?? 0, nowMs: Date.now() }); if (!c.keepReview) { c.needsAdminReview = false; c.reviewReason = null; } note("refund_confirmed", `${r.id} ${r.amount}`); return finish("refunded"); }
    note("refund_not_confirmed", `${r.id} status=${r.status ?? "unknown"}`);
    // Failed after being sent: the recovery flow owns re-sending; this flow never sends a second refund.
    if (r.status === "failed" || r.status === "canceled") { review("Stripe did not complete the buyer refund"); return finish("refund_failed"); }
    c.nextCheckAt = nextRefundCheckAt({ status: "refund_pending", recheckCount: 0, nowMs: Date.now() });
    return finish("refund_pending");
  };
  // Every refund ever sent for this case; a succeeded one wins, then one still in progress, then the newest failure.
  const mine = refunds.data.filter((r) => r.metadata?.["refund_case"] === caseKey);
  const existing = mine.find((r) => refundConfirmed(r.status)) ?? mine.find((r) => r.status !== "failed" && r.status !== "canceled") ?? mine[0];
  if (existing) return settle(existing);
  if (prior?.status === "refunded") return prior;

  const refundCents = input.refundCents ?? charge.amount - charge.amount_refunded;
  if (prior && prior.refundCents > 0 && prior.refundCents !== refundCents) throw new Error("Refund amount changed for this case");
  c.refundCents = refundCents;

  // 1. Exactly what was transferred to the seller from this charge.
  const readTransfers = async (): Promise<TransferState[]> => {
    const group = charge.transfer_group ?? pi.transfer_group;
    if (!group) return [];
    const list = await stripe.transfers.list({ transfer_group: group, limit: 100 });
    if (list.has_more) throw new Error("Too many transfers to verify; needs staff review");
    const mine = list.data.filter((t) => idOf(t.source_transaction) === charge.id);
    if (input.sellerAccountId && mine.some((t) => idOf(t.destination) !== input.sellerAccountId)) throw new Error("A transfer on this payment went to a different account; needs staff review");
    return mine.map((t) => ({ id: t.id, amountCents: t.amount, reversedCents: t.amount_reversed, created: t.created }));
  };
  const before = await readTransfers();
  const plan = planRefund({ chargeCents: charge.amount, alreadyRefundedCents: charge.amount_refunded, refundCents, transfers: before });
  note("planned", `refund=${refundCents} transferred=${plan.transferredCents} to_reverse=${plan.reversalCents}`);
  if (input.sellerNetCents != null && !reserveProtected(input.sellerNetCents, plan.transferredCents, input.fullRelease === true)) { c.keepReview = true; review(input.fullRelease ? "More than the seller's earnings was released on this order" : "More than 95% of the seller's earnings was released on this order"); }

  // 2. Take the seller's share back first.
  let failure: string | null = null;
  for (const s of plan.steps) {
    try {
      const rv = await stripe.transfers.createReversal(s.transferId, { amount: s.amountCents, metadata: { refund_case: caseKey, order_id: input.orderId } }, { idempotencyKey: reversalIdempotencyKey(input.environment, caseKey, s) });
      note("reversal_created", `${rv.id} ${rv.amount} from ${s.transferId}`);
    } catch (e) { failure = errorCode(e); note("reversal_failed", `${s.transferId} ${s.amountCents}: ${failure}`); break; }
  }

  // 3. Confirm with Stripe, not with our own bookkeeping.
  const after = await readTransfers();
  const sum = (ts: TransferState[]) => ts.reduce((n, t) => n + t.reversedCents, 0);
  c.reversedCents += Math.max(0, sum(after) - sum(before));
  const missing = Math.max(0, plan.targetReversedCents - sum(after));
  if (missing > 0 || failure) {
    c.sellerDebtCents = missing;
    note("seller_debt_recorded", `${missing} owed by seller ${input.sellerId}`);
    review(`Seller share could not be taken back (${failure ?? "not confirmed"}); buyer refund is waiting`);
    return finish("pending_seller_recovery");
  }
  c.sellerDebtCents = 0;
  note("reversal_confirmed", `seller share reversed in total: ${sum(after)}`);
  // Stripe can accept a take-back the seller cannot cover; that shortfall is a debt, not a success to hide.
  if (stripe.balance && input.sellerAccountId && plan.reversalCents > 0) {
    try {
      const b = await stripe.balance.retrieve({}, { stripeAccount: input.sellerAccountId });
      const usd = [...b.available, ...b.pending].filter((x) => x.currency === "usd").reduce((n, x) => n + x.amount, 0);
      if (usd < 0) {
        c.sellerNegativeBalanceCents = -usd; c.keepReview = true;
        note("seller_debt_recorded", `${-usd} negative Stripe balance for seller ${input.sellerId}`);
        review("Seller's Stripe balance is below zero after the take-back");
      }
    } catch (e) { note("seller_balance_unread", errorCode(e)); }
  }

  // 4. Only now refund the buyer.
  let refund: StripeRefund;
  try {
    refund = await stripe.refunds.create({ payment_intent: pi.id, amount: refundCents, reason: "requested_by_customer", metadata: { refund_case: caseKey, order_id: input.orderId } }, { idempotencyKey: buyerRefundIdempotencyKey(input.environment, caseKey) });
  } catch (e) {
    const code = errorCode(e);
    note("refund_failed", code);
    review(`Buyer refund could not be sent (${code}); seller share is already back with the platform`);
    return finish("refund_pending");
  }
  // 5. "Refunded" only on Stripe's confirmation.
  return settle(refundConfirmed(refund.status) ? refund : await stripe.refunds.retrieve(refund.id));
}

/** Keeps cases in memory, for tests and fake-money runs only. */
export function memoryRefundCaseStore(): RefundCaseStore & { all(): RefundCase[] } {
  const m = new Map<string, RefundCase>();
  return {
    load: async (k) => { const c = m.get(k); return c ? structuredClone(c) : null; },
    save: async (c) => { m.set(c.caseKey, structuredClone(c)); },
    all: () => [...m.values()],
  };
}
