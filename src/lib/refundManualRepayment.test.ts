import { describe, expect, it } from "vitest";
import { memoryRefundCaseStore, type RefundCase } from "./refundOrder.server";
import { memoryRefundAlerts, recoverRefundCase, type RecoveryStripe } from "./refundRecovery.server";
import { manualRepaymentProblems } from "./refundManualRepayment";
import { confirmManualRepayment, ManualRepaymentRefused, memoryManualRepayments, recordManualRepayment } from "./refundManualRepayment.server";

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0);
const A = "00000000-0000-4000-8000-0000000000a1", B = "00000000-0000-4000-8000-0000000000b2";
const entry = { amountCents: 5000, method: "bank_transfer", reference: "WIRE-20261205-7731", sentOn: "2026-12-05", staffId: A };

/** Stripe stand-in: a $50.00 charge whose only refund for the case failed after being accepted. */
function fake(status = "failed") {
  const charge = { id: "ch_1", amount: 5000, amount_refunded: status === "failed" ? 0 : 5000, livemode: false };
  const refunds = [{ id: "re_1", status, amount: 5000, created: T0 / 1000 - 600, charge: "ch_1", failure_reason: status === "failed" ? "expired_or_canceled_card" : null, metadata: { refund_case: "case-late-1" } as Record<string, string> }];
  let creates = 0;
  const stripe: RecoveryStripe = {
    refunds: {
      retrieve: async (id) => ({ ...refunds.find((r) => r.id === id)! }),
      list: async () => ({ data: refunds.map((r) => ({ ...r })), has_more: false }),
      create: async (p) => { creates++; const r = { id: `re_${refunds.length + 1}`, status: "succeeded", amount: p.amount, created: T0 / 1000 + creates, charge: "ch_1", failure_reason: null, metadata: p.metadata ?? {} }; refunds.push(r); charge.amount_refunded += p.amount; return { ...r }; },
    },
    charges: { retrieve: async () => ({ ...charge }) },
  };
  return { stripe, refunds, creates: () => creates };
}
const failedCase = (over: Partial<RefundCase> = {}): RefundCase => ({
  caseKey: "case-late-1", orderId: "order-1", sellerId: "seller-1", environment: "sandbox", status: "refund_failed", refundCents: 5000,
  reversedCents: 1425, sellerDebtCents: 0, sellerNegativeBalanceCents: 0, keepReview: false, needsAdminReview: true, reviewReason: "failed",
  refundId: "re_1", events: [], refundAttempts: 1, recheckCount: 0, manualRefundRequired: true, ...over,
});
async function setup(c = failedCase(), status = "failed") {
  const f = fake(status), store = memoryRefundCaseStore(), repayments = memoryManualRepayments();
  await store.save(c);
  return { f, store, repayments };
}
const refused = async (run: Promise<unknown>) => { try { await run; } catch (e) { return e instanceof ManualRepaymentRefused ? e.problems.join("; ") : `error: ${(e as Error).message}`; } return "accepted"; };

describe("repaying a buyer whose card can no longer be refunded", () => {
  it("records one repayment for exactly the amount owed and leaves the card refund marked failed", async () => {
    const { f, store, repayments } = await setup();
    const r = await recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 });
    expect(r.recorded).toBe(true);
    expect(repayments.all()).toHaveLength(1);
    const c = (await store.load("case-late-1"))!;
    expect(c.status).toBe("refund_failed");
    expect(c.reversedCents).toBe(1425);
    expect(f.creates()).toBe(0);
  });

  it("a second entry for the same case never creates a second repayment, even at the same moment", async () => {
    const { f, store, repayments } = await setup();
    const both = await Promise.all([1, 2].map(() => recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 })));
    expect(both.filter((x) => x.recorded)).toHaveLength(1);
    expect((await recordManualRepayment(f.stripe, store, repayments, { ...entry, reference: "OTHER-9999", caseKey: "case-late-1", nowMs: T0 })).recorded).toBe(false);
    expect(repayments.all()).toHaveLength(1);
  });

  it("is refused while Stripe shows a card refund succeeded or still in progress", async () => {
    for (const status of ["succeeded", "pending"]) {
      const { f, store, repayments } = await setup(failedCase(), status);
      expect(await refused(recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 }))).toMatch(/succeeded|in progress/);
      expect(repayments.all()).toHaveLength(0);
    }
  });

  it("is refused for a case that is refunded, still retrying, or not marked for another way of paying", async () => {
    for (const over of [{ status: "refunded" as const, needsAdminReview: false }, { manualRefundRequired: false }, { status: "refund_pending" as const }]) {
      const { f, store, repayments } = await setup(failedCase(over));
      expect(await refused(recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 }))).toMatch(/not waiting/);
    }
  });

  it("refuses a wrong amount, an unknown way of paying, a missing reference, a card number and a future date", () => {
    const base = { ...entry, stillOwedCents: 5000, nowMs: T0 };
    expect(manualRepaymentProblems(base)).toEqual([]);
    expect(manualRepaymentProblems({ ...base, amountCents: 4999 })[0]).toMatch(/exactly/);
    expect(manualRepaymentProblems({ ...base, amountCents: 5001 })[0]).toMatch(/exactly/);
    expect(manualRepaymentProblems({ ...base, method: "cash" })[0]).toMatch(/Unknown/);
    expect(manualRepaymentProblems({ ...base, reference: " " })[0]).toMatch(/reference/);
    expect(manualRepaymentProblems({ ...base, reference: "4242 4242 4242 4242" })[0]).toMatch(/card or account/);
    expect(manualRepaymentProblems({ ...base, sentOn: "2026-12-09" })[0]).toMatch(/future/);
    expect(manualRepaymentProblems({ ...base, sentOn: "2026-13-40" })[0]).toMatch(/real date/);
  });

  it("must be confirmed by a different staff member, once", async () => {
    const { f, store, repayments } = await setup();
    await recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 });
    expect(await refused(confirmManualRepayment(store, repayments, { caseKey: "case-late-1", staffId: A }))).toMatch(/different staff/);
    expect((await confirmManualRepayment(store, repayments, { caseKey: "case-late-1", staffId: B, nowMs: T0 })).confirmed).toBe(true);
    expect((await confirmManualRepayment(store, repayments, { caseKey: "case-late-1", staffId: B, nowMs: T0 })).confirmed).toBe(false);
    expect(repayments.all()[0]).toMatchObject({ confirmedBy: B, recordedBy: A });
  });

  it("after a repayment is recorded, a staff re-send and the automatic re-check never send another card refund", async () => {
    const { f, store, repayments } = await setup();
    await recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 });
    const repaid = async (k: string) => (await repayments.load(k)) !== null;
    const alerts = memoryRefundAlerts();
    for (const staffRetry of [true, false]) {
      const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 3_600_000, repaid, ...(staffRetry ? { staffRetry } : {}) });
      expect(r.action).toBe("manual");
    }
    expect(f.creates()).toBe(0);
    expect((await store.load("case-late-1"))!.manualRefundRequired).toBe(true);
  });

  it("a staff re-send takes the case out of 'pay another way' before any money moves, so a repayment cannot be recorded beside it", async () => {
    const { f, store, repayments } = await setup();
    const seen: boolean[] = [];
    const watching: typeof store = { ...store, save: async (c) => { seen.push(c.manualRefundRequired === true); await store.save(c); } };
    const r = await recoverRefundCase(f.stripe, watching, memoryRefundAlerts(), { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    expect(r.action).toBe("retry");
    expect(f.creates()).toBe(1);
    expect(seen).toContain(false);
    expect(await refused(recordManualRepayment(f.stripe, store, repayments, { ...entry, caseKey: "case-late-1", nowMs: T0 }))).toMatch(/not waiting/);
  });
});
