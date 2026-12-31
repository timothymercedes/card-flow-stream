// Withdrawal fee transaction workflow (built Dec 31 2026; NOT connected to a real provider).
// One state machine from quote to receipt, driven by the existing database steps (withdrawal_fee_quote / _attach /
// _settle, payout_reserve_record_cost). The provider is an injected FeeCollector: only a test double exists. Until the
// Owner approves a collection method Stripe has confirmed in writing, no collector is passed anywhere in the app, and
// `payoutPlan` then holds any withdrawal that has a fee attached instead of sending it.
//
//   quote --seller accepts (agreement version + exact figures)--> attached (pending)
//   pending --payout paid--> collect (same retry key every time) --confirmed--> collected --> actual provider cost recorded
//   pending --payout failed / cancelled / never sent--> void (seller pays nothing)
//   collected --payout returned or reversed--> refund through the collector --confirmed--> refunded (in proportion)
//   an unclear provider answer decides nothing and is retried; past the time limit it is raised to the Owner.
import { WITHDRAWAL_FEE_POLICIES, feeTier, policyRate, type WithdrawalMethod } from "./withdrawalFee";

export type FeeChargeState = "pending" | "collected" | "void" | "partially_refunded" | "refunded";
export type FeeCharge = { requestId: string; sellerId: string; environment: "live" | "sandbox"; policyVersion: string; method: WithdrawalMethod; grossCents: number; feeCents: number; netCents: number; state: FeeChargeState; collectedCents: number; refundedCents: number; createdAt: string };

export type CollectorAnswer =
  | { status: "succeeded"; ref: string; /** Stripe's own charge for this step, when the provider reports one, with its transaction id. */ providerCostCents?: number | null; providerCostRef?: string | null }
  | { status: "refused"; reason: string }
  | { status: "uncertain"; reason: string };
/** How the fee is actually taken from, and returned to, the seller. No production implementation exists. */
export interface FeeCollector {
  readonly method: string;
  collect(input: { requestId: string; sellerId: string; account: string; cents: number; currency: "usd"; idempotencyKey: string; payoutId?: string }): Promise<CollectorAnswer>;
  refund(input: { requestId: string; sellerId: string; account: string; cents: number; currency: "usd"; idempotencyKey: string; payoutId?: string }): Promise<CollectorAnswer>;
}
type Rpc = { data: unknown; error: { message: string; code?: string } | null };
export interface FeeDb { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Rpc>; from(table: string): any } // eslint-disable-line @typescript-eslint/no-explicit-any
export type FeeDeps = { db: FeeDb; collector: FeeCollector | null; now?: () => number };

export const FEE_COLLECTION_TIME_LIMIT_MS = 72 * 3600 * 1000;
export const collectKey = (requestId: string) => `wfee:${requestId}`;
/** Keyed on the running total returned, like the database step, so a second partial return is a new, single refund. */
export const refundKey = (requestId: string, totalReturnedCents: number) => `wfee-refund:${requestId}:${totalReturnedCents}`;

const COLS = "payout_request_id,seller_id,environment,policy_version,method,gross_cents,fee_cents,net_cents,state,collected_cents,refunded_cents,created_at";
/** The fee attached to a withdrawal, or null. Throws when the record cannot be read: the caller must not guess. */
export async function readFeeCharge(db: FeeDb, requestId: string): Promise<FeeCharge | null> {
  const r = await db.from("withdrawal_fee_charges").select(COLS).eq("payout_request_id", requestId).maybeSingle();
  if (r?.error) throw new Error("The withdrawal fee record could not be read.");
  const c = r?.data;
  if (!c || typeof c.payout_request_id !== "string") return null;
  return { requestId: c.payout_request_id, sellerId: c.seller_id, environment: c.environment, policyVersion: c.policy_version, method: c.method, grossCents: Number(c.gross_cents), feeCents: Number(c.fee_cents), netCents: Number(c.net_cents), state: c.state, collectedCents: Number(c.collected_cents), refundedCents: Number(c.refunded_cents), createdAt: String(c.created_at) };
}
async function call(db: FeeDb, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, unknown>;
}

export type AcceptInput = {
  requestId: string; sellerId: string; environment: "live" | "sandbox"; method: WithdrawalMethod; instantEligible: boolean;
  /** Exactly what the seller was shown and confirmed. */
  seen: { policyVersion: string; feeCents: number; netCents: number };
  /** The Seller Agreement version this seller has accepted, and the one the fee policy is disclosed in. */
  acceptedAgreementVersion: string | null; policyAgreementVersion: string | null;
};
export type AcceptResult = { ok: true; feeCents: number; netCents: number; policyVersion: string; recorded: boolean } | { ok: false; reason: "agreement_not_accepted" | "stale_quote" | "not_open" | "not_found" | "instant_unavailable" | "instant_not_eligible" | "refused" };
/** Ties the confirmed fee to the request. A fee is never attached for a seller who has not accepted the agreement version that discloses it. */
export async function acceptFeeQuote(db: FeeDb, i: AcceptInput): Promise<AcceptResult> {
  if (i.seen.feeCents > 0 && (!i.policyAgreementVersion || i.acceptedAgreementVersion !== i.policyAgreementVersion)) return { ok: false, reason: "agreement_not_accepted" };
  const r = await call(db, "withdrawal_fee_attach", { _request: i.requestId, _seller: i.sellerId, _environment: i.environment, _method: i.method, _seen_version: i.seen.policyVersion, _seen_fee_cents: i.seen.feeCents, _seen_net_cents: i.seen.netCents, _instant_eligible: i.instantEligible });
  if (r["ok"] === true) return { ok: true, feeCents: Number(r["fee_cents"] ?? 0), netCents: Number(r["net_cents"] ?? 0), policyVersion: String(r["policy_version"] ?? "none"), recorded: r["recorded"] === true || r["reason"] === "already_attached" };
  const reason = String(r["reason"] ?? "");
  const known = ["stale_quote", "not_open", "not_found", "instant_unavailable", "instant_not_eligible"] as const;
  return { ok: false, reason: (known as readonly string[]).includes(reason) ? (reason as (typeof known)[number]) : reason === "already_attached" ? "stale_quote" : "refused" };
}

export type PayoutPlan = { action: "send"; cents: number; feeCents: number } | { action: "hold"; reason: "fee_collection_not_connected" | "fee_record_mismatch" | "fee_closed" | "owner_exception_required" };
/** What to send to the bank. With no fee attached this is the full amount, exactly as today. */
export function payoutPlan(charge: FeeCharge | null, requestGrossCents: number, collectorConnected: boolean): PayoutPlan {
  if (!charge) return { action: "send", cents: requestGrossCents, feeCents: 0 };
  if (charge.grossCents !== requestGrossCents || charge.feeCents + charge.netCents !== charge.grossCents) return { action: "hold", reason: "fee_record_mismatch" };
  if (charge.netCents <= 0) return { action: "hold", reason: "owner_exception_required" };
  if (charge.state !== "pending") return { action: "hold", reason: "fee_closed" };
  if (!collectorConnected) return { action: "hold", reason: "fee_collection_not_connected" };
  return { action: "send", cents: charge.netCents, feeCents: charge.feeCents };
}

export type PayoutEvent = { status: "paid" | "failed" | "canceled" | "not_sent" | "returned" | "partially_reversed"; payoutId: string; account: string; reversedGrossCents?: number };
export type FeeStep = { outcome: "no_fee" | "collected" | "void" | "refunded" | "unchanged" | "retry" | "needs_owner"; reason?: string; cents?: number; alert?: boolean };

async function alert(db: FeeDb, kind: string, charge: FeeCharge, details: Record<string, unknown>) {
  try { await db.from("financial_integrity_alerts").insert({ severity: "critical", kind, amount_cents: charge.feeCents, details: { payout_request_id: charge.requestId, seller_id: charge.sellerId, ...details } }); } catch { /* the step outcome already says it needs the Owner */ }
}

/** Applies one provider report about the payout to its fee. Safe to repeat: every provider call reuses its retry key and every database step is single-use. */
export async function applyPayoutToFee(deps: FeeDeps, requestId: string, ev: PayoutEvent): Promise<FeeStep> {
  const charge = await readFeeCharge(deps.db, requestId);
  if (!charge) return { outcome: "no_fee" };
  const now = (deps.now ?? Date.now)();
  if (ev.status === "paid") {
    if (charge.state !== "pending") return { outcome: "unchanged" };
    if (!deps.collector) { await alert(deps.db, "withdrawal_fee_uncollected", charge, { why: "no_collection_method" }); return { outcome: "needs_owner", reason: "fee_collection_not_connected", alert: true }; }
    const a = await safely(() => deps.collector!.collect({ requestId, sellerId: charge.sellerId, account: ev.account, cents: charge.feeCents, currency: "usd", idempotencyKey: collectKey(requestId), payoutId: ev.payoutId }));
    if (a.status === "succeeded") {
      await call(deps.db, "withdrawal_fee_settle", { _request: requestId, _event: "paid", _provider_ref: a.ref });
      await recordProviderCost(deps.db, charge, a);
      return { outcome: "collected", cents: charge.feeCents };
    }
    const late = now - Date.parse(charge.createdAt) > FEE_COLLECTION_TIME_LIMIT_MS;
    if (a.status === "refused" || late) { await alert(deps.db, "withdrawal_fee_uncollected", charge, { why: a.status === "refused" ? "provider_refused" : "time_limit", detail: a.reason.slice(0, 200) }); return { outcome: "needs_owner", reason: a.status === "refused" ? "provider_refused" : "time_limit", alert: true }; }
    return { outcome: "retry", reason: a.reason.slice(0, 200) };
  }
  // The payout did not stand (in whole or in part). Whatever was collected goes back through the provider first; the
  // record says "returned" only after the provider confirms it, so a seller is never told early.
  const outstanding = Math.max(0, charge.collectedCents - charge.refundedCents);
  let owed = outstanding;
  if (ev.status === "partially_reversed") {
    const back = Math.min(Math.max(0, ev.reversedGrossCents ?? 0), charge.grossCents);
    owed = Math.min(outstanding, Math.max(0, Math.floor((charge.feeCents * back) / charge.grossCents) - charge.refundedCents));
    if (charge.state === "pending" || charge.state === "void") return { outcome: "needs_owner", reason: "provider_mismatch", alert: true };
  }
  let ref = ev.payoutId;
  if (owed > 0) {
    if (!deps.collector) { await alert(deps.db, "withdrawal_fee_refund_pending", charge, { why: "no_collection_method", cents: owed }); return { outcome: "needs_owner", reason: "fee_collection_not_connected", cents: owed, alert: true }; }
    const a = await safely(() => deps.collector!.refund({ requestId, sellerId: charge.sellerId, account: ev.account, cents: owed, currency: "usd", idempotencyKey: refundKey(requestId, charge.refundedCents + owed), payoutId: ev.payoutId }));
    if (a.status !== "succeeded") {
      const late = now - Date.parse(charge.createdAt) > FEE_COLLECTION_TIME_LIMIT_MS;
      if (a.status === "refused" || late) { await alert(deps.db, "withdrawal_fee_refund_pending", charge, { why: a.status, cents: owed, detail: a.reason.slice(0, 200) }); return { outcome: "needs_owner", reason: "refund_not_confirmed", cents: owed, alert: true }; }
      return { outcome: "retry", reason: a.reason.slice(0, 200), cents: owed };
    }
    ref = a.ref;
  }
  const r = await call(deps.db, "withdrawal_fee_settle", { _request: requestId, _event: ev.status, _provider_ref: ref, ...(ev.status === "partially_reversed" ? { _reversed_gross_cents: ev.reversedGrossCents ?? 0 } : {}) });
  if (r["ok"] !== true) return { outcome: "needs_owner", reason: String(r["reason"] ?? "refused"), alert: true };
  return owed > 0 ? { outcome: "refunded", cents: owed } : { outcome: charge.collectedCents === 0 && ev.status !== "partially_reversed" ? "void" : "unchanged" };
}

async function safely(run: () => Promise<CollectorAnswer>): Promise<CollectorAnswer> {
  try { return await run(); } catch (e) { return { status: "uncertain", reason: e instanceof Error ? e.message : "The provider did not answer." }; }
}
/** Stripe's actual charge for the step, by Stripe's own id, once. Never an estimate: nothing is recorded without both. */
async function recordProviderCost(db: FeeDb, charge: FeeCharge, a: Extract<CollectorAnswer, { status: "succeeded" }>) {
  if (!a.providerCostRef || !Number.isSafeInteger(a.providerCostCents) || !(a.providerCostCents! > 0)) return;
  try { await call(db, "payout_reserve_record_cost", { _environment: charge.environment, _kind: charge.method === "instant" ? "provider_instant_payout" : "provider_standard_payout", _amount_cents: a.providerCostCents, _period: new Date().toISOString().slice(0, 7), _provider_ref: a.providerCostRef, _seller: charge.sellerId, _request: charge.requestId, _note: "Reported with the fee collection" }); }
  catch (e) { console.error("[withdrawal fee] provider cost not recorded", charge.requestId, e instanceof Error ? e.message : e); }
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
export type FeeReceipt = { requested: string; fee: string; deposited: string; rate: string; policyVersion: string; method: WithdrawalMethod; status: string; feeReturned: string | null; feeKept: string };
/** What the seller sees for one withdrawal. A fee shows as charged only once it has actually been collected. */
export function feeReceipt(c: FeeCharge): FeeReceipt {
  const kept = Math.max(0, c.collectedCents - c.refundedCents);
  const status = c.state === "pending" ? "Fee not charged yet. It is charged only when your bank payout is confirmed."
    : c.state === "collected" ? "Fee charged."
    : c.state === "void" ? "No fee charged: the payout did not go through."
    : c.state === "refunded" ? "Fee returned in full." : "Part of the fee was returned.";
  const policy = WITHDRAWAL_FEE_POLICIES.find((p) => p.version === c.policyVersion) ?? null;
  const rate = policy ? policyRate(policy, c.method, c.grossCents) : null;
  const rateText = rate?.kind === "flat" ? `${usd(rate.cents)} flat` : `${((c.feeCents / c.grossCents) * 100).toFixed(2)}%`;
  return { requested: usd(c.grossCents), fee: usd(c.feeCents), deposited: usd(c.netCents), rate: rateText, policyVersion: c.policyVersion, method: c.method, status, feeReturned: c.refundedCents > 0 ? usd(c.refundedCents) : null, feeKept: usd(kept) };
}
/** The Owner's accounting line for one withdrawal fee: what was agreed, taken, returned and kept. */
export function feeAccountingRow(c: FeeCharge) {
  const policy = WITHDRAWAL_FEE_POLICIES.find((p) => p.version === c.policyVersion) ?? null;
  const rate = policy ? policyRate(policy, c.method, c.grossCents) : null;
  return { requestId: c.requestId, sellerId: c.sellerId, environment: c.environment, method: c.method, policyVersion: c.policyVersion, tier: feeTier(policy, c.method, c.grossCents), rateBps: rate?.kind === "percent" ? rate.bps : null, flatFeeCents: rate?.kind === "flat" ? rate.cents : null, grossCents: c.grossCents, agreedFeeCents: c.feeCents, netCents: c.netCents, collectedCents: c.collectedCents, refundedCents: c.refundedCents, keptCents: Math.max(0, c.collectedCents - c.refundedCents), state: c.state, balanced: c.grossCents === c.feeCents + c.netCents && c.refundedCents <= c.collectedCents && c.collectedCents <= c.feeCents };
}
