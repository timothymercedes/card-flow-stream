import { describe, expect, it, vi } from "vitest";
import { memoryRefundCaseStore, type RefundCase } from "./refundOrder.server";
import type { RecoveryStripe } from "./refundRecovery.server";
import { memoryManualRepayments } from "./refundManualRepayment.server";
import { loadRepaymentQueue, RepaymentForbidden, staffConfirmRepayment, staffRecordRepayment, type StaffDeps } from "./refundRepaymentStaff.server";
import { canUseRepaymentScreen, confirmBlocker, dollarsToCents, repaymentFormProblems, repaymentScreenNotice, repaymentStage } from "./refundRepaymentStaff";
import { memoryDb } from "@/test/helpers/memoryDb";

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0);
const A = "00000000-0000-4000-8000-0000000000a1", B = "00000000-0000-4000-8000-0000000000b2";
const KEY = "case-late-1";
const entry = { caseKey: KEY, amountCents: 5000, method: "bank_transfer", reference: "WIRE-20261205-7731", sentOn: "2026-12-05" };

/** A $50.00 charge whose card refund for the case failed after being accepted. */
function setup(over: Partial<StaffDeps> = {}, refundStatus = "failed") {
  const refunds = [{ id: "re_1", status: refundStatus, amount: 5000, created: T0 / 1000 - 600, charge: "ch_1", failure_reason: "expired_or_canceled_card", metadata: { refund_case: KEY } }];
  let stripeReads = 0, refundsSent = 0;
  const stripe = {
    refunds: { retrieve: async () => { stripeReads++; return { ...refunds[0]! }; }, list: async () => ({ data: refunds.map((r) => ({ ...r })), has_more: false }), create: async () => { refundsSent++; throw new Error("no refund may be sent from this screen"); } },
    charges: { retrieve: async () => ({ id: "ch_1", amount: 5000, amount_refunded: 0, livemode: false }) },
  } as unknown as RecoveryStripe;
  const store = memoryRefundCaseStore(), repayments = memoryManualRepayments();
  const c: RefundCase = { caseKey: KEY, orderId: "order-1", sellerId: "seller-1", environment: "sandbox", status: "refund_failed", refundCents: 5000, reversedCents: 1425, sellerDebtCents: 0, sellerNegativeBalanceCents: 0, keepReview: false, needsAdminReview: true, reviewReason: "failed", refundId: "re_1", events: [], refundAttempts: 1, recheckCount: 0, manualRefundRequired: true };
  const deps = (staffId: string, more: Partial<StaffDeps> = {}): StaffDeps => ({ released: "true", roles: ["admin"], staffId, store, repayments, stripeFor: () => stripe, nowMs: T0, ...over, ...more });
  return { store, repayments, deps, ready: store.save(c), reads: () => stripeReads, sent: () => refundsSent };
}

describe("staff repayment screen: closed until approved", () => {
  it("is closed unless the release value is exactly \"true\" and the records exist", () => {
    for (const v of [undefined, "", "TRUE", "1", "yes", " true"]) expect(repaymentScreenNotice({ released: v, storageReady: true })).toMatch(/Not switched on/);
    expect(repaymentScreenNotice({ released: "true", storageReady: false })).toMatch(/not been set up/);
    expect(repaymentScreenNotice({ released: "true", storageReady: true })).toBeNull();
  });
  it("while closed, recording and confirming are refused before Stripe or any record is touched", async () => {
    const s = setup({ released: undefined }); await s.ready;
    expect(await staffRecordRepayment(s.deps(A), entry)).toMatchObject({ ok: false });
    expect(await staffConfirmRepayment(s.deps(B), { caseKey: KEY })).toMatchObject({ ok: false });
    expect(s.repayments.all()).toHaveLength(0);
    expect(s.reads()).toBe(0);
  });
  it("while closed, the list reads no case; with the switch on but no records in the database it stays closed", async () => {
    const db = memoryDb({});
    const from = vi.fn(db.from);
    expect(await loadRepaymentQueue({ from }, { released: undefined, roles: ["owner"], staffId: A })).toMatchObject({ active: false, cases: [] });
    expect(from).not.toHaveBeenCalled();
    const absent = { from: () => { const q: any = { select: () => q, order: () => q, limit: () => q, eq: () => q, then: (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "PGRST205" } }).then(r) }; return q; } };
    expect(await loadRepaymentQueue(absent, { released: "true", roles: ["owner"], staffId: A })).toMatchObject({ active: false, cases: [] });
  });
});

describe("staff repayment screen: who may use it", () => {
  it("only the owner and administrators; everyone else is refused on every action, open or closed", async () => {
    expect(canUseRepaymentScreen(["owner"])).toBe(true);
    expect(canUseRepaymentScreen(["admin"])).toBe(true);
    for (const roles of [[], ["moderator"], ["support"], ["user"], ["seller"]]) {
      expect(canUseRepaymentScreen(roles)).toBe(false);
      const s = setup({ roles }); await s.ready;
      await expect(staffRecordRepayment(s.deps(A), entry)).rejects.toBeInstanceOf(RepaymentForbidden);
      await expect(staffConfirmRepayment(s.deps(B), { caseKey: KEY })).rejects.toBeInstanceOf(RepaymentForbidden);
      await expect(loadRepaymentQueue(memoryDb({}), { released: "true", roles, staffId: A })).rejects.toBeInstanceOf(RepaymentForbidden);
      await expect(loadRepaymentQueue(memoryDb({}), { released: undefined, roles, staffId: A })).rejects.toBeInstanceOf(RepaymentForbidden);
      expect(s.repayments.all()).toHaveLength(0);
    }
  });
});

describe("staff repayment screen: the two-person rule, exact amount and no duplicates", () => {
  it("one staff member records, the same one cannot confirm, a different one can, and it is confirmed once", async () => {
    const s = setup(); await s.ready;
    expect(await staffRecordRepayment(s.deps(A), entry)).toEqual({ ok: true, changed: true });
    expect(await staffConfirmRepayment(s.deps(A), { caseKey: KEY })).toEqual({ ok: false, problems: ["The repayment must be confirmed by a different staff member"] });
    expect(s.repayments.all()[0]).toMatchObject({ recordedBy: A, confirmedBy: null });
    expect(await staffConfirmRepayment(s.deps(B), { caseKey: KEY })).toEqual({ ok: true, changed: true });
    expect(s.repayments.all()[0]).toMatchObject({ recordedBy: A, confirmedBy: B, amountCents: 5000 });
    expect(await staffConfirmRepayment(s.deps(B), { caseKey: KEY })).toEqual({ ok: false, problems: ["This repayment was already confirmed."] });
  });
  it("refuses any amount other than exactly what is owed", async () => {
    const s = setup(); await s.ready;
    for (const amountCents of [4999, 5001, 1]) expect(await staffRecordRepayment(s.deps(A), { ...entry, amountCents })).toMatchObject({ ok: false });
    expect(s.repayments.all()).toHaveLength(0);
  });
  it("a second repayment for the same case is refused, by the same or another staff member", async () => {
    const s = setup(); await s.ready;
    await staffRecordRepayment(s.deps(A), entry);
    for (const who of [A, B]) expect(await staffRecordRepayment(s.deps(who), { ...entry, reference: "WIRE-OTHER-0002" })).toEqual({ ok: false, problems: ["A repayment is already recorded for this case. It cannot be recorded twice."] });
    expect(s.repayments.all()).toHaveLength(1);
    expect(s.repayments.all()[0]!.reference).toBe("WIRE-20261205-7731");
  });
  it.each(["succeeded", "pending"])("refuses to record while Stripe shows a card refund %s, so the buyer is never paid twice", async (status) => {
    const s = setup({}, status); await s.ready;
    expect(await staffRecordRepayment(s.deps(A), entry)).toMatchObject({ ok: false });
    expect(s.repayments.all()).toHaveLength(0);
  });
  it("never sends a refund itself, and leaves a dated trail on the case", async () => {
    const s = setup(); await s.ready;
    await staffRecordRepayment(s.deps(A), entry); await staffConfirmRepayment(s.deps(B), { caseKey: KEY });
    expect(s.sent()).toBe(0);
    expect((await s.store.load(KEY))!.events.map((e) => e.type)).toEqual(["manual_repayment_recorded", "manual_repayment_confirmed"]);
  });
  it("an unknown case and a case not waiting for repayment are refused", async () => {
    const s = setup(); await s.ready;
    expect(await staffRecordRepayment(s.deps(A), { ...entry, caseKey: "case-unknown-9" })).toEqual({ ok: false, problems: ["This refund case was not found."] });
    const c = (await s.store.load(KEY))!; c.manualRefundRequired = false; await s.store.save(c);
    expect(await staffRecordRepayment(s.deps(A), entry)).toMatchObject({ ok: false });
    expect(s.repayments.all()).toHaveLength(0);
  });
});

describe("staff repayment screen: what is shown", () => {
  it("lists waiting cases with the exact amount owed, who recorded and who confirmed", async () => {
    const db = memoryDb({
      refund_recovery_cases: [
        { case_key: KEY, environment: "sandbox", order_id: "order-1", refund_cents: 5000, status: "refund_failed", manual_refund_required: true, updated_at: "2026-12-05T10:00:00Z", events: [{ at: "2026-12-05T09:00:00Z", type: "refund_failed_later", detail: "x" }, { at: "2026-12-05T09:30:00Z", type: "internal_note", detail: "hidden" }] },
        { case_key: "case-fine-0002", environment: "sandbox", order_id: "order-2", refund_cents: 900, status: "refunded", manual_refund_required: false, updated_at: "2026-12-05T10:00:00Z", events: [] },
      ],
      refund_manual_repayments: [{ case_key: KEY, amount_cents: 5000, method: "check", reference: "CHK-1042", sent_on: "2026-12-05", note: null, recorded_by: A, recorded_at: "2026-12-05T11:00:00Z", confirmed_by: null, confirmed_at: null }],
      profiles: [{ id: A, username: "ana" }],
    });
    const q = await loadRepaymentQueue(db, { released: "true", roles: ["admin"], staffId: B });
    expect(q).toMatchObject({ active: true, viewerId: B });
    expect(q.cases).toHaveLength(1);
    expect(q.cases[0]).toMatchObject({ caseKey: KEY, owedCents: 5000, failedAt: "2026-12-05T09:00:00Z", repayment: { amountCents: 5000, recordedByName: "@ana", confirmedBy: null } });
    expect(q.cases[0]!.history).toEqual([{ at: "2026-12-05T09:00:00Z", text: "Stripe reported that the card refund failed" }]);
    expect(repaymentStage(q.cases[0]!)).toBe("needs_confirmation");
    expect(confirmBlocker(q.cases[0]!, B)).toBeNull();
    expect(confirmBlocker(q.cases[0]!, A)).toMatch(/different staff member/);
  });
  it("reads dollar amounts strictly and explains a wrong amount in dollars", () => {
    expect(dollarsToCents("50")).toBe(5000); expect(dollarsToCents("$50.00")).toBe(5000); expect(dollarsToCents("50.5")).toBe(5050); expect(dollarsToCents("128.49")).toBe(12849);
    for (const bad of ["", "50.001", "-50", "fifty", "5e3", "50,00.1x"]) expect(dollarsToCents(bad)).toBeNull();
    const f = { amount: "49.99", method: "bank_transfer", reference: "WIRE-1", sentOn: "2026-12-05", note: "" };
    expect(repaymentFormProblems(f, { owedCents: 5000 }, A, T0)).toEqual(["The amount must be exactly what the buyer is still owed ($50.00)"]);
    expect(repaymentFormProblems({ ...f, amount: "50.00" }, { owedCents: 5000 }, A, T0)).toEqual([]);
    expect(repaymentFormProblems({ ...f, amount: "50.00", reference: "4242 4242 4242 4242" }, { owedCents: 5000 }, A, T0)).toEqual(["The reference must not contain a card or account number"]);
  });
});
