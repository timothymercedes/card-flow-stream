/**
 * Recovery for buyer refunds that Stripe accepted and later failed (server only).
 * Re-reads every refund Stripe holds for a case and brings the record back to the truth:
 * a failed refund is never left as "refunded", staff are alerted once per failure, and a
 * re-send happens only when no refund for the case is succeeded or still in progress.
 * The seller's share stays recovered throughout; this file never creates a transfer,
 * a transfer reversal or a payout.
 * Not wired to any schedule or Stripe notification: both need separate owner approval.
 */
import { refundConfirmed } from "@/lib/paymentConfirmation";
import { refundCaseKey, type RefundEnvironment } from "@/lib/refundOrder";
import type { RefundCase, RefundCaseStore } from "@/lib/refundOrder.server";
import { decideRefundRecovery, nextRefundCheckAt, refundAttemptIdempotencyKey, refundCaseBalances, type CaseRefund, type RecoveryDecision } from "@/lib/refundRecovery";

type SR = { id: string; status?: string | null; amount: number; created: number; charge?: unknown; payment_intent?: unknown; failure_reason?: string | null; metadata?: Record<string, string> | null };
/** The few Stripe calls recovery is allowed to make. */
export interface RecoveryStripe {
  refunds: {
    retrieve(id: string): Promise<SR>;
    list(p: { charge: string; limit: number }): Promise<{ data: SR[]; has_more: boolean }>;
    create(p: { charge: string; amount: number; reason?: "requested_by_customer"; metadata?: Record<string, string> }, o?: { idempotencyKey?: string }): Promise<SR>;
  };
  charges: { retrieve(id: string): Promise<{ id: string; amount: number; amount_refunded: number; livemode: boolean }> };
}
export type RefundAlertKind = "refund_failed_later" | "manual_refund_required" | "retry_sent" | "retry_failed" | "duplicate_refund" | "recovered";
export type RefundAlert = { alertKey: string; caseKey: string; environment: RefundEnvironment; kind: RefundAlertKind; detail: string };
/** Staff alerts; raise() answers false when that exact alert was already raised. */
export interface RefundAlerts { raise(a: RefundAlert): Promise<boolean> }
/** Keeps the order in step with the truth. Optional: the database version needs its own approval. */
export interface RefundOrderBook {
  /** The order must stop showing as refunded: Stripe failed this refund. */
  reopen(orderId: string, failedRefundId: string): Promise<void>;
  /** The order is refunded by this (re-sent) refund. */
  settle(orderId: string, refundId: string): Promise<void>;
}
export type RecoveryResult = {
  refundCase: RefundCase; action: RecoveryDecision["action"] | "retry_refused";
  buyerRefundedCents: number; buyerStillOwedCents: number; sellerShareRecoveredCents: number;
  /** Alerts newly raised by this call (kinds). */
  alerts: RefundAlertKind[];
};

const idOf = (v: unknown): string => (typeof v === "string" ? v : String((v as { id?: string } | null)?.id ?? ""));
const code = (e: unknown): string => { const x = e as { code?: string; raw?: { code?: string }; type?: string }; return String(x?.code ?? x?.raw?.code ?? x?.type ?? "stripe_error").slice(0, 60); };
const toCaseRefund = (r: SR): CaseRefund => ({ id: r.id, status: r.status ?? null, amountCents: r.amount, created: r.created, failureReason: r.failure_reason ?? null });

export async function recoverRefundCase(
  stripe: RecoveryStripe, store: RefundCaseStore, alerts: RefundAlerts,
  p: { caseKey: string; staffRetry?: boolean; nowMs?: number; orders?: RefundOrderBook;
    /** True when the buyer was already repaid outside Stripe for this case: no card refund is ever sent again. */
    repaid?: (caseKey: string) => Promise<boolean> },
): Promise<RecoveryResult> {
  const caseKey = refundCaseKey(p.caseKey), nowMs = p.nowMs ?? Date.now();
  const c = await store.load(caseKey);
  if (!c) throw new Error("Unknown refund case");
  const raised: RefundAlertKind[] = [];
  const note = (type: string, detail: string) => { c.events.push({ at: new Date(nowMs).toISOString(), type, detail }); };
  const alert = async (kind: RefundAlertKind, key: string, detail: string) => {
    if (await alerts.raise({ alertKey: `${kind}:${c.environment}:${key}`, caseKey, environment: c.environment, kind, detail: detail.slice(0, 500) })) raised.push(kind);
  };
  const result = (action: RecoveryResult["action"], refunds: CaseRefund[]): RecoveryResult =>
    ({ refundCase: c, action, ...refundCaseBalances({ refundCents: c.refundCents, reversedCents: c.reversedCents, refunds }), alerts: raised });
  // No buyer refund was ever sent: the reversal-first flow owns this case, not recovery.
  if (!c.refundId) return result("none", []);

  const known = await stripe.refunds.retrieve(c.refundId);
  if (known.metadata?.["refund_case"] !== caseKey) throw new Error("Refund on record belongs to another case");
  const charge = await stripe.charges.retrieve(idOf(known.charge));
  if (charge.livemode !== (c.environment === "live")) throw new Error("Payment does not belong to this environment");
  const readMine = async (): Promise<CaseRefund[]> => {
    const list = await stripe.refunds.list({ charge: charge.id, limit: 100 });
    if (list.has_more) throw new Error("Too many refunds to verify; needs staff review");
    return list.data.filter((r) => r.metadata?.["refund_case"] === caseKey).map(toCaseRefund);
  };
  let mine = await readMine();
  let decision = decideRefundRecovery({ refunds: mine, nowMs, ...(p.staffRetry ? { staffRetry: true } : {}) });
  const wasRefunded = c.status === "refunded", wasFailed = c.status === "refund_failed";
  const stamp = async (retryAtMs?: number | null) => {
    c.refundAttempts = Math.max(c.refundAttempts ?? 0, mine.length);
    c.lastCheckedAt = new Date(nowMs).toISOString();
    c.nextCheckAt = nextRefundCheckAt({ status: c.status, recheckCount: c.recheckCount ?? 0, nowMs, retryAtMs: retryAtMs ?? null });
    await store.save(c);
  };
  const markFailed = async (failed: CaseRefund) => {
    const first = c.status !== "refund_failed" || c.refundId !== failed.id;
    c.status = "refund_failed"; c.refundId = failed.id; c.needsAdminReview = true;
    c.reviewReason = `Stripe failed the buyer refund after accepting it (${failed.failureReason ?? "unknown"}); the buyer has not been refunded`;
    if (first) note("refund_failed_later", `${failed.id} ${failed.amountCents} ${failed.failureReason ?? "unknown"}`);
    await alert("refund_failed_later", failed.id, `Order ${c.orderId}: Stripe failed refund ${failed.id} of ${failed.amountCents} cents (${failed.failureReason ?? "unknown"}). The buyer has not been refunded; the seller's share (${c.reversedCents} cents) stays with the platform.`);
    if (wasRefunded && p.orders) await p.orders.reopen(c.orderId, failed.id);
  };
  const confirm = async (d: Extract<RecoveryDecision, { action: "confirmed" }>) => {
    const changed = c.status !== "refunded" || c.refundId !== d.refund.id;
    c.refundId = d.refund.id; c.sellerDebtCents = 0; c.manualRefundRequired = false; c.status = "refunded";
    if (changed) { c.recheckCount = 0; note("refund_confirmed", `${d.refund.id} ${d.refund.amountCents}`); }
    else c.recheckCount = (c.recheckCount ?? 0) + 1;
    if (d.duplicates.length > 0) {
      c.keepReview = true; c.needsAdminReview = true; c.reviewReason = "More than one buyer refund succeeded for this case";
      await alert("duplicate_refund", d.duplicates.map((x) => x.id).join("+"), `Order ${c.orderId}: ${d.duplicates.length + 1} refunds succeeded for one case.`);
    } else if (!c.keepReview) { c.needsAdminReview = false; c.reviewReason = null; }
    if (wasFailed || (changed && mine.length > 1)) {
      await alert("recovered", d.refund.id, `Order ${c.orderId}: buyer refund ${d.refund.id} of ${d.refund.amountCents} cents is confirmed.`);
      if (p.orders) await p.orders.settle(c.orderId, d.refund.id);
    }
    await stamp();
    return result("confirmed", mine);
  };

  if (decision.action === "none") { await stamp(); return result("none", mine); }
  if (decision.action === "confirmed") return confirm(decision);
  if (decision.action === "in_progress") {
    // A refund once confirmed cannot go back to "in progress"; only an unfinished case follows it.
    if (!wasRefunded) { c.status = "refund_pending"; c.refundId = decision.refund.id; }
    await stamp();
    return result("in_progress", mine);
  }
  await markFailed(decision.failed);
  if (decision.action === "manual") {
    c.manualRefundRequired = true;
    await alert("manual_refund_required", decision.failed.id, `Order ${c.orderId}: ${decision.reason}. Amount still owed to the buyer: ${c.refundCents} cents.`);
    await stamp();
    return result("manual", mine);
  }
  if (decision.action === "retry_later") { await stamp(decision.retryAtMs); return result("retry_later", mine); }

  // Re-send. The failed state is saved BEFORE any money moves, so a crash can never leave "refunded" on record.
  const attempt = decision.attempt;
  // The buyer was already repaid another way: a card refund now would pay them twice.
  if (p.repaid && await p.repaid(caseKey)) { c.manualRefundRequired = true; await stamp(); return result("manual", mine); }
  // Claim the re-send on the record first. A database that holds a repayment for this case refuses
  // this save, and a repayment cannot be recorded once it is saved, so the two can never both happen.
  c.manualRefundRequired = false;
  await stamp();
  const fresh = await stripe.charges.retrieve(charge.id);
  if (fresh.amount - fresh.amount_refunded < c.refundCents) {
    c.manualRefundRequired = true;
    await alert("manual_refund_required", `${decision.failed.id}:room`, `Order ${c.orderId}: the payment no longer has ${c.refundCents} cents left to refund; staff must check it.`);
    await stamp();
    return result("retry_refused", mine);
  }
  // Read again right before sending: another worker may already have re-sent it.
  mine = await readMine();
  decision = decideRefundRecovery({ refunds: mine, nowMs, staffRetry: true });
  if (decision.action === "confirmed") return confirm(decision);
  if (p.repaid && await p.repaid(caseKey)) { c.manualRefundRequired = true; await stamp(); return result("manual", mine); }
  if (decision.action !== "retry" || decision.attempt !== attempt) { await stamp(); return result(decision.action === "retry" ? "retry_refused" : decision.action, mine); }
  let sent: CaseRefund;
  try {
    sent = toCaseRefund(await stripe.refunds.create(
      { charge: charge.id, amount: c.refundCents, reason: "requested_by_customer", metadata: { refund_case: caseKey, order_id: c.orderId, refund_attempt: String(attempt) } },
      { idempotencyKey: refundAttemptIdempotencyKey(c.environment, caseKey, attempt) },
    ));
  } catch (e) {
    // Two workers at the same moment: Stripe lets one through. If its refund is there, follow it instead of alerting.
    const now = await readMine();
    const other = now.find((r) => !mine.some((m) => m.id === r.id));
    if (!other) {
      // Stripe allows no second card refund on a payment once a refund to that card has failed.
      if (/previous attempt to refund/i.test((e as Error).message ?? "")) {
        c.manualRefundRequired = true;
        note("refund_retry_blocked", `attempt ${attempt}: Stripe accepts no further refund to this card`);
        await alert("manual_refund_required", `${decision.failed.id}:blocked`, `Order ${c.orderId}: Stripe accepts no further refund to this card after the failed one. ${c.refundCents} cents must reach the buyer another way.`);
        await stamp();
        return result("manual", mine);
      }
      note("refund_retry_failed", `attempt ${attempt}: ${code(e)}`);
      await alert("retry_failed", `${caseKey}:${attempt}:${code(e)}`, `Order ${c.orderId}: re-sending the buyer refund (attempt ${attempt}) was refused by Stripe (${code(e)}).`);
      await stamp(nowMs + 3_600_000);
      return result("retry_refused", mine);
    }
    sent = other;
  }
  note("refund_retry_sent", `attempt ${attempt}: ${sent.id} ${sent.amountCents} status=${sent.status ?? "unknown"}`);
  await alert("retry_sent", sent.id, `Order ${c.orderId}: buyer refund re-sent (attempt ${attempt}, ${sent.id}, ${sent.amountCents} cents).`);
  mine = await readMine();
  if (!mine.some((r) => r.id === sent.id)) mine.push(sent);
  c.refundId = sent.id; c.manualRefundRequired = false;
  if (refundConfirmed(sent.status)) {
    c.status = "refunded"; c.recheckCount = 0; c.sellerDebtCents = 0;
    if (!c.keepReview) { c.needsAdminReview = false; c.reviewReason = null; }
    note("refund_confirmed", `${sent.id} ${sent.amountCents}`);
    await alert("recovered", sent.id, `Order ${c.orderId}: buyer refund ${sent.id} of ${sent.amountCents} cents is confirmed.`);
    if (p.orders) await p.orders.settle(c.orderId, sent.id);
  } else if (sent.status === "failed" || sent.status === "canceled") {
    c.status = "refund_failed";
  } else {
    c.status = "refund_pending";
  }
  await stamp();
  return result("retry", mine);
}

/** Cases whose re-read is due. */
export interface RefundRecoveryQueue { due(nowIso: string, limit: number): Promise<string[]> }
export type SweepSummary = { checked: number; confirmed: number; failed: number; retried: number; waiting: number; errors: number };

/** Re-reads every due case. One broken case never stops the others, and nothing here throws. */
export async function sweepRefundRecovery(p: {
  stripeFor(env: RefundEnvironment): RecoveryStripe | null; store: RefundCaseStore; alerts: RefundAlerts; queue: RefundRecoveryQueue;
  limit?: number; nowMs?: number; orders?: RefundOrderBook; repaid?: (caseKey: string) => Promise<boolean>;
}): Promise<SweepSummary> {
  const nowMs = p.nowMs ?? Date.now();
  const out: SweepSummary = { checked: 0, confirmed: 0, failed: 0, retried: 0, waiting: 0, errors: 0 };
  let keys: string[] = [];
  try { keys = await p.queue.due(new Date(nowMs).toISOString(), Math.min(Math.max(p.limit ?? 25, 1), 100)); } catch { out.errors++; return out; }
  for (const caseKey of keys) {
    try {
      const c = await p.store.load(caseKey);
      const stripe = c ? p.stripeFor(c.environment) : null;
      if (!c || !stripe) { out.waiting++; continue; }
      const r = await recoverRefundCase(stripe, p.store, p.alerts, { caseKey, nowMs, ...(p.orders ? { orders: p.orders } : {}), ...(p.repaid ? { repaid: p.repaid } : {}) });
      out.checked++;
      if (r.action === "confirmed") out.confirmed++;
      else if (r.action === "retry") out.retried++;
      else if (r.action === "manual" || r.action === "retry_later" || r.action === "retry_refused") out.failed++;
      else out.waiting++;
    } catch (e) {
      out.errors++;
      console.error(`[refund-recovery] ${caseKey} could not be re-read: ${(e as Error).name}`);
    }
  }
  return out;
}

/** Alerts kept in memory, for tests and fake-money runs only. */
export function memoryRefundAlerts(): RefundAlerts & { all(): RefundAlert[] } {
  const m = new Map<string, RefundAlert>();
  return { raise: async (a) => { if (m.has(a.alertKey)) return false; m.set(a.alertKey, a); return true; }, all: () => [...m.values()] };
}
