// Runs the staff repayment screen's server code against a local PostgREST in front of the real table layout.
import { PostgrestClient } from "@supabase/postgrest-js";
import { databaseRefundCaseStore, supabaseRefundCaseDb } from "@/lib/refundCaseStore.server";
import { databaseManualRepayments } from "@/lib/refundManualRepayment.server";
import type { RecoveryStripe } from "@/lib/refundRecovery.server";
import { loadRepaymentQueue, staffConfirmRepayment, staffRecordRepayment, type StaffDeps } from "@/lib/refundRepaymentStaff.server";

const db = new PostgrestClient(process.env["API_URL"]!, { headers: { Authorization: `Bearer ${process.env["API_TOKEN"]!}` } });
const A = "00000000-0000-4000-8000-0000000000ad", B = "00000000-0000-4000-8000-0000000000b2";
let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? "PASS" : "FAIL"}: ${name}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`); if (!ok) failed++; };

/** Stripe stand-in: each case's only card refund failed after being accepted (or succeeded, for the refusal check). */
function stripe(status: "failed" | "succeeded"): RecoveryStripe {
  const refund = (id: string) => { const key = id.replace(/^re_/, ""); return { id, status, amount: key.endsWith("2") ? 12849 : 5000, created: Date.now() / 1000 - 600, charge: `ch_${key}`, failure_reason: status === "failed" ? "expired_or_canceled_card" : null, metadata: { refund_case: key } as Record<string, string> }; };
  return {
    refunds: { retrieve: async (id) => refund(id), list: async (p) => ({ data: [refund(`re_${String(p.charge).replace(/^ch_/, "")}`)], has_more: false }), create: async () => { throw new Error("no card refund may be sent by this screen"); } },
    charges: { retrieve: async (id) => ({ id, amount: 5000, amount_refunded: 0, livemode: false }) },
  } as RecoveryStripe;
}
const deps = (staffId: string, roles: string[], released: string | undefined, status: "failed" | "succeeded" = "failed"): StaffDeps => ({
  released, roles, staffId, store: databaseRefundCaseStore(supabaseRefundCaseDb(db as never)), repayments: databaseManualRepayments(db as never), stripeFor: () => stripe(status),
});
const today = new Date().toISOString().slice(0, 10);
const entry = { caseKey: "case-int-0001", amountCents: 5000, method: "bank_transfer", reference: "WIRE-20261205-7731", sentOn: today };

const shut = await loadRepaymentQueue(db, { released: undefined, roles: ["admin"], staffId: A });
check("switch off: screen stays closed and lists no case", !shut.active && shut.cases.length === 0, shut);
let forbidden = false; try { await loadRepaymentQueue(db, { released: "true", roles: ["user"], staffId: A }); } catch { forbidden = true; }
check("a member without a staff role is refused", forbidden);
const open = await loadRepaymentQueue(db, { released: "true", roles: ["admin"], staffId: A });
check("switch on: both waiting cases are listed from the real tables", open.active && open.cases.length === 2, open);
const c1 = open.cases.find((c) => c.caseKey === "case-int-0001");
check("the exact amount owed is shown ($50.00)", c1?.owedCents === 5000 && c1.repayment === null, c1);
check("the case history is shown", (c1?.history.length ?? 0) >= 1, c1?.history);
const closedWrite = await staffRecordRepayment(deps(A, ["admin"], undefined), entry);
check("switch off: recording is refused", !closedWrite.ok, closedWrite);
const wrong = await staffRecordRepayment(deps(A, ["admin"], "true"), { ...entry, amountCents: 4999 });
check("a different amount than owed is refused", !wrong.ok, wrong);
const paidAlready = await staffRecordRepayment(deps(A, ["admin"], "true", "succeeded"), { ...entry, caseKey: "case-int-0002", amountCents: 12849 });
check("refused when Stripe shows the card refund succeeded", !paidAlready.ok, paidAlready);
const both = await Promise.all([staffRecordRepayment(deps(A, ["admin"], "true"), entry), staffRecordRepayment(deps(B, ["owner"], "true"), { ...entry, reference: "WIRE-OTHER-0001" })]);
check("two staff recording at the same moment leave one repayment", both.filter((r) => r.ok).length === 1, both);
const again = await staffRecordRepayment(deps(A, ["admin"], "true"), entry);
check("a second repayment for the same case is refused", !again.ok, again);
const after = await loadRepaymentQueue(db, { released: "true", roles: ["admin"], staffId: A });
const rec = after.cases.find((c) => c.caseKey === "case-int-0001")?.repayment;
check("the recorded repayment is read back with who recorded it", !!rec && rec.amountCents === 5000 && /^@staff[ab]$/.test(rec.recordedByName) && rec.confirmedBy === null, rec);
const recorder = rec!.recordedBy, other = recorder === A ? B : A;
const self = await staffConfirmRepayment(deps(recorder, ["admin"], "true"), { caseKey: "case-int-0001" });
check("the person who recorded it cannot confirm it", !self.ok, self);
const second = await staffConfirmRepayment(deps(other, ["owner"], "true"), { caseKey: "case-int-0001" });
check("a second staff member confirms it", second.ok, second);
const twice = await staffConfirmRepayment(deps(other, ["owner"], "true"), { caseKey: "case-int-0001" });
check("it cannot be confirmed twice", !twice.ok, twice);
const done = await loadRepaymentQueue(db, { released: "true", roles: ["owner"], staffId: B });
const fin = done.cases.find((c) => c.caseKey === "case-int-0001");
check("the finished record shows both people and a dated history", !!fin?.repayment?.confirmedBy && fin.repayment.confirmedBy !== fin.repayment.recordedBy && fin.history.length >= 3, fin);
console.log(`\nscreen integration: ${failed === 0 ? "all passed" : `${failed} FAILED`}`);
process.exit(failed ? 1 : 0);
