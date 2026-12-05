/**
 * Staff actions for manual refund repayments (server only). Every action checks, in this order:
 * the caller's staff role, the owner's release switch, then the rules in refundManualRepayment.server.ts
 * (Stripe re-read, exact amount, one repayment per case, two different staff). Sends no money.
 */
import type { RefundCaseStore } from "@/lib/refundOrder.server";
import type { RecoveryStripe } from "@/lib/refundRecovery.server";
import { confirmManualRepayment, ManualRepaymentRefused, recordManualRepayment, type ManualRepaymentStore } from "@/lib/refundManualRepayment.server";
import { canUseRepaymentScreen, repaymentScreenNotice, type RepaymentCase, type RepaymentQueue } from "@/lib/refundRepaymentStaff";

export type StaffDeps = {
  released: string | undefined; roles: readonly string[]; staffId: string;
  store: RefundCaseStore; repayments: ManualRepaymentStore;
  stripeFor(environment: "sandbox" | "live"): RecoveryStripe; nowMs?: number;
};
export type StaffResult = { ok: true; changed: boolean } | { ok: false; problems: string[] };
export class RepaymentForbidden extends Error { constructor() { super("forbidden: staff role required"); this.name = "RepaymentForbidden"; } }

function closed(d: Pick<StaffDeps, "released" | "roles">): StaffResult | null {
  if (!canUseRepaymentScreen(d.roles)) throw new RepaymentForbidden();
  const notice = repaymentScreenNotice({ released: d.released, storageReady: true });
  return notice ? { ok: false, problems: [notice] } : null;
}
const refusal = (e: unknown): StaffResult => {
  if (e instanceof ManualRepaymentRefused) return { ok: false, problems: e.problems };
  if (e instanceof RepaymentForbidden) throw e;
  // Details stay in the server log; staff get a plain line and nothing is half-saved (each step is one write).
  console.error("manual repayment action failed", (e as Error).message);
  return { ok: false, problems: [/not available yet/.test((e as Error).message) ? "The repayment records are not set up yet." : "This could not be completed. Nothing was recorded. Check the case and try again."] };
};

export async function staffRecordRepayment(d: StaffDeps, p: { caseKey: string; amountCents: number; method: string; reference: string; sentOn: string; note?: string | null }): Promise<StaffResult> {
  const shut = closed(d); if (shut) return shut;
  try {
    const c = await d.store.load(p.caseKey);
    if (!c) return { ok: false, problems: ["This refund case was not found."] };
    const r = await recordManualRepayment(d.stripeFor(c.environment), d.store, d.repayments, { ...p, staffId: d.staffId, ...(d.nowMs != null ? { nowMs: d.nowMs } : {}) });
    return r.recorded ? { ok: true, changed: true } : { ok: false, problems: ["A repayment is already recorded for this case. It cannot be recorded twice."] };
  } catch (e) { return refusal(e); }
}

export async function staffConfirmRepayment(d: StaffDeps, p: { caseKey: string }): Promise<StaffResult> {
  const shut = closed(d); if (shut) return shut;
  try {
    const r = await confirmManualRepayment(d.store, d.repayments, { caseKey: p.caseKey, staffId: d.staffId, ...(d.nowMs != null ? { nowMs: d.nowMs } : {}) });
    return r.confirmed ? { ok: true, changed: true } : { ok: false, problems: ["This repayment was already confirmed."] };
  } catch (e) { return refusal(e); }
}

type Client = { from(table: string): any };
const missing = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204");
const EVENT_TEXT: Record<string, string> = {
  refund_failed_later: "Stripe reported that the card refund failed", manual_refund_required: "Marked: must be refunded another way",
  manual_repayment_recorded: "Repayment recorded", manual_repayment_confirmed: "Repayment confirmed by a second staff member",
};

/** The cases waiting to be repaid another way, with their repayment record. Closed -> no case is read. */
export async function loadRepaymentQueue(db: Client, p: { released: string | undefined; roles: readonly string[]; staffId: string }): Promise<RepaymentQueue> {
  if (!canUseRepaymentScreen(p.roles)) throw new RepaymentForbidden();
  const none = (notice: string): RepaymentQueue => ({ active: false, notice, viewerId: p.staffId, cases: [] });
  if (p.released !== "true") return none(repaymentScreenNotice({ released: p.released, storageReady: true })!);
  const { data: paid, error: e1 } = await db.from("refund_manual_repayments").select("*").order("recorded_at", { ascending: false }).limit(200);
  if (missing(e1)) return none(repaymentScreenNotice({ released: p.released, storageReady: false })!);
  if (e1) throw new Error("Repayments could not be read");
  const { data: cases, error: e2 } = await db.from("refund_recovery_cases").select("case_key,environment,order_id,refund_cents,status,manual_refund_required,events,updated_at")
    .eq("status", "refund_failed").eq("manual_refund_required", true).order("updated_at", { ascending: false }).limit(200);
  if (missing(e2)) return none(repaymentScreenNotice({ released: p.released, storageReady: false })!);
  if (e2) throw new Error("Refund cases could not be read");
  const byCase = new Map<string, any>(((paid ?? []) as any[]).map((r) => [r.case_key, r]));
  const staffIds = [...new Set(((paid ?? []) as any[]).flatMap((r) => [r.recorded_by, r.confirmed_by]).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (staffIds.length) {
    const { data: people } = await db.from("profiles").select("id,username").in("id", staffIds);
    for (const x of (people ?? []) as { id: string; username: string | null }[]) names.set(x.id, x.username ? `@${x.username}` : "Staff member");
  }
  const name = (id: string | null) => (id ? names.get(id) ?? "Staff member" : null);
  const out: RepaymentCase[] = ((cases ?? []) as any[]).map((c) => {
    const r = byCase.get(c.case_key);
    const events = (Array.isArray(c.events) ? c.events : []) as { at: string; type: string; detail: string }[];
    return {
      caseKey: c.case_key, environment: c.environment, orderId: c.order_id, owedCents: Number(c.refund_cents),
      failedAt: events.find((e) => e.type === "refund_failed_later")?.at ?? c.updated_at ?? null,
      history: events.filter((e) => EVENT_TEXT[e.type]).slice(-20).map((e) => ({ at: e.at, text: EVENT_TEXT[e.type]! })),
      repayment: r ? {
        amountCents: Number(r.amount_cents), method: r.method, reference: r.reference, sentOn: r.sent_on, note: r.note ?? null,
        recordedBy: r.recorded_by, recordedByName: name(r.recorded_by)!, recordedAt: r.recorded_at,
        confirmedBy: r.confirmed_by ?? null, confirmedByName: name(r.confirmed_by ?? null), confirmedAt: r.confirmed_at ?? null,
      } : null,
    };
  });
  return { active: true, notice: null, viewerId: p.staffId, cases: out };
}
