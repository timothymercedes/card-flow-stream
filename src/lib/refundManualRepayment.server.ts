/**
 * Recording that a buyer was repaid outside Stripe (server only).
 * Stripe is read again first: a repayment is refused while any card refund for the case is
 * succeeded or still in progress, so a buyer is never paid twice. The case stays "refund failed"
 * (the card refund did fail); the repayment is its own permanent record.
 * This file sends no money and makes no Stripe change. Not wired to any screen or endpoint.
 */
import { refundCaseKey } from "@/lib/refundOrder";
import type { RefundCaseStore } from "@/lib/refundOrder.server";
import { decideRefundRecovery, refundCaseBalances, type CaseRefund } from "@/lib/refundRecovery";
import type { RecoveryStripe } from "@/lib/refundRecovery.server";
import { manualRepaymentConfirmProblem, manualRepaymentProblems, type ManualRepaymentInput } from "@/lib/refundManualRepayment";

export type ManualRepayment = {
  caseKey: string; environment: "sandbox" | "live"; orderId: string; amountCents: number; method: string; reference: string;
  sentOn: string; note: string | null; recordedBy: string; recordedAt: string; confirmedBy: string | null; confirmedAt: string | null;
};
export interface ManualRepaymentStore {
  load(caseKey: string): Promise<ManualRepayment | null>;
  /** False when the case already has a repayment. */
  insert(r: ManualRepayment): Promise<boolean>;
  /** False when it was already confirmed. */
  confirm(caseKey: string, staffId: string, atIso: string): Promise<boolean>;
}
export class ManualRepaymentRefused extends Error {
  constructor(readonly problems: string[]) { super(problems[0] ?? "Repayment refused"); this.name = "ManualRepaymentRefused"; }
}
const idOf = (v: unknown): string => (typeof v === "string" ? v : String((v as { id?: string } | null)?.id ?? ""));

export async function recordManualRepayment(
  stripe: RecoveryStripe, store: RefundCaseStore, repayments: ManualRepaymentStore,
  p: ManualRepaymentInput & { caseKey: string; nowMs?: number },
): Promise<{ recorded: boolean; repayment: ManualRepayment }> {
  const caseKey = refundCaseKey(p.caseKey), nowMs = p.nowMs ?? Date.now();
  const c = await store.load(caseKey);
  if (!c) throw new Error("Unknown refund case");
  const prior = await repayments.load(caseKey);
  if (prior) return { recorded: false, repayment: prior };
  if (c.status !== "refund_failed" || !c.manualRefundRequired || !c.refundId) {
    throw new ManualRepaymentRefused(["This refund is not waiting to be repaid another way"]);
  }
  const known = await stripe.refunds.retrieve(c.refundId);
  if (known.metadata?.["refund_case"] !== caseKey) throw new Error("Refund on record belongs to another case");
  const charge = await stripe.charges.retrieve(idOf(known.charge));
  if (charge.livemode !== (c.environment === "live")) throw new Error("Payment does not belong to this environment");
  const list = await stripe.refunds.list({ charge: charge.id, limit: 100 });
  if (list.has_more) throw new Error("Too many refunds to verify; needs staff review");
  const mine: CaseRefund[] = list.data.filter((r) => r.metadata?.["refund_case"] === caseKey)
    .map((r) => ({ id: r.id, status: r.status ?? null, amountCents: r.amount, created: r.created, failureReason: r.failure_reason ?? null }));
  const now = decideRefundRecovery({ refunds: mine, nowMs });
  if (now.action === "confirmed") throw new ManualRepaymentRefused(["Stripe shows a card refund succeeded for this case; the buyer must not be paid again"]);
  if (now.action === "in_progress") throw new ManualRepaymentRefused(["A card refund for this case is still in progress at Stripe; wait for its result"]);
  const owed = refundCaseBalances({ refundCents: c.refundCents, reversedCents: c.reversedCents, refunds: mine }).buyerStillOwedCents;
  const problems = manualRepaymentProblems({ ...p, stillOwedCents: owed, nowMs });
  if (problems.length) throw new ManualRepaymentRefused(problems);
  const repayment: ManualRepayment = {
    caseKey, environment: c.environment, orderId: c.orderId, amountCents: p.amountCents, method: p.method, reference: p.reference.trim(),
    sentOn: p.sentOn, note: p.note?.trim() || null, recordedBy: p.staffId, recordedAt: new Date(nowMs).toISOString(), confirmedBy: null, confirmedAt: null,
  };
  if (!(await repayments.insert(repayment))) return { recorded: false, repayment: (await repayments.load(caseKey)) ?? repayment };
  c.events.push({ at: repayment.recordedAt, type: "manual_repayment_recorded", detail: `${p.amountCents} ${p.method}` });
  await store.save(c);
  return { recorded: true, repayment };
}

export async function confirmManualRepayment(
  store: RefundCaseStore, repayments: ManualRepaymentStore, p: { caseKey: string; staffId: string; nowMs?: number },
): Promise<{ confirmed: boolean; repayment: ManualRepayment }> {
  const caseKey = refundCaseKey(p.caseKey), at = new Date(p.nowMs ?? Date.now()).toISOString();
  const r = await repayments.load(caseKey);
  if (!r) throw new Error("No repayment is recorded for this case");
  const problem = manualRepaymentConfirmProblem({ recordedBy: r.recordedBy, confirmedBy: r.confirmedBy, staffId: p.staffId });
  if (problem === "already_confirmed") return { confirmed: false, repayment: r };
  if (problem) throw new ManualRepaymentRefused([problem]);
  if (!(await repayments.confirm(caseKey, p.staffId, at))) return { confirmed: false, repayment: (await repayments.load(caseKey)) ?? r };
  const c = await store.load(caseKey);
  if (c) { c.events.push({ at, type: "manual_repayment_confirmed", detail: `${r.amountCents} ${r.method}` }); await store.save(c); }
  return { confirmed: true, repayment: { ...r, confirmedBy: p.staffId, confirmedAt: at } };
}

/** Repayments kept in memory, for tests only. */
export function memoryManualRepayments(): ManualRepaymentStore & { all(): ManualRepayment[] } {
  const m = new Map<string, ManualRepayment>();
  return {
    load: async (k) => { const r = m.get(k); return r ? { ...r } : null; },
    insert: async (r) => { if (m.has(r.caseKey)) return false; m.set(r.caseKey, { ...r }); return true; },
    confirm: async (k, by, at) => { const r = m.get(k); if (!r || r.confirmedBy) return false; r.confirmedBy = by; r.confirmedAt = at; return true; },
    all: () => [...m.values()],
  };
}

type DbError = { code?: string } | null;
const missing = (e: DbError) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204");
/** The real database (refund_manual_repayments, an unapplied review candidate): refuses when the table is absent. */
export function databaseManualRepayments(admin: { from(table: string): any }): ManualRepaymentStore {
  const t = () => admin.from("refund_manual_repayments");
  const gone = () => new Error("Repayment records are not available yet");
  return {
    async load(k) {
      const { data, error } = await t().select("*").eq("case_key", k).maybeSingle();
      if (missing(error)) throw gone();
      if (error) throw new Error("Repayment record could not be read");
      return data ? { caseKey: data.case_key, environment: data.environment, orderId: data.order_id, amountCents: Number(data.amount_cents), method: data.method, reference: data.reference, sentOn: data.sent_on, note: data.note, recordedBy: data.recorded_by, recordedAt: data.recorded_at, confirmedBy: data.confirmed_by, confirmedAt: data.confirmed_at } : null;
    },
    async insert(r) {
      const { error } = await t().insert({ case_key: r.caseKey, environment: r.environment, order_id: r.orderId, amount_cents: r.amountCents, method: r.method, reference: r.reference, sent_on: r.sentOn, note: r.note, recorded_by: r.recordedBy, recorded_at: r.recordedAt });
      if (!error) return true;
      if (error.code === "23505") return false;
      if (missing(error)) throw gone();
      throw new Error("Repayment could not be saved");
    },
    async confirm(k, by, at) {
      const { data, error } = await t().update({ confirmed_by: by, confirmed_at: at }).eq("case_key", k).is("confirmed_by", null).select("case_key");
      if (missing(error)) throw gone();
      if (error) throw new Error("Repayment could not be confirmed");
      return Array.isArray(data) && data.length === 1;
    },
  };
}
