import { describe, expect, it } from "vitest";
import { memoryRefundCaseStore, type RefundCase } from "./refundOrder.server";
import { decideRefundRecovery, nextRefundCheckAt, refundAttemptIdempotencyKey, refundCaseFromEvent, REFUND_MAX_ATTEMPTS, type CaseRefund } from "./refundRecovery";
import { memoryRefundAlerts, recoverRefundCase, sweepRefundRecovery, type RecoveryStripe, type RefundOrderBook } from "./refundRecovery.server";
import { buyerRefundIdempotencyKey } from "./refundOrder";

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0);
const rf = (id: string, status: string, created: number, failureReason: string | null = null, amountCents = 5000): CaseRefund => ({ id, status, amountCents, created, failureReason });

/** Stripe stand-in: one $50.00 charge already refunded once by re_1 for the case. */
function fake(o: { createThrows?: string; createStatus?: string } = {}) {
  const charge = { id: "ch_1", amount: 5000, amount_refunded: 5000, livemode: false };
  const refunds: { id: string; status: string; amount: number; created: number; charge: string; failure_reason: string | null; metadata: Record<string, string> }[] = [
    { id: "re_1", status: "succeeded", amount: 5000, created: T0 / 1000 - 600, charge: "ch_1", failure_reason: null, metadata: { refund_case: "case-late-1" } },
  ];
  const seen = new Map<string, (typeof refunds)[number]>();
  let creates = 0;
  const stripe: RecoveryStripe = {
    refunds: {
      retrieve: async (id) => ({ ...refunds.find((r) => r.id === id)! }),
      list: async () => ({ data: [...refunds].reverse().map((r) => ({ ...r })), has_more: false }),
      create: async (p, opt) => {
        const k = opt?.idempotencyKey ?? "";
        const prior = seen.get(k);
        if (prior) return { ...prior };
        if (o.createThrows) throw Object.assign(new Error("refused"), { code: o.createThrows });
        if (p.amount > charge.amount - charge.amount_refunded) throw Object.assign(new Error("over refund"), { code: "charge_already_refunded" });
        creates++;
        const r = { id: `re_${refunds.length + 1}`, status: o.createStatus ?? "succeeded", amount: p.amount, created: T0 / 1000 + creates, charge: "ch_1", failure_reason: null, metadata: p.metadata ?? {} };
        refunds.push(r); seen.set(k, r);
        if (r.status !== "failed") charge.amount_refunded += p.amount;
        return { ...r };
      },
    },
    charges: { retrieve: async () => ({ ...charge }) },
  };
  /** What Stripe does later: the refund fails and the money returns to the platform. */
  const failLater = (id: string, reason = "expired_or_canceled_card") => { const r = refunds.find((x) => x.id === id)!; r.status = "failed"; r.failure_reason = reason; charge.amount_refunded -= r.amount; };
  return { stripe, refunds, charge, failLater, creates: () => creates };
}
const refundedCase = (over: Partial<RefundCase> = {}): RefundCase => ({
  caseKey: "case-late-1", orderId: "order-1", sellerId: "seller-1", environment: "sandbox", status: "refunded", refundCents: 5000,
  reversedCents: 1425, sellerDebtCents: 0, sellerNegativeBalanceCents: 0, keepReview: false, needsAdminReview: false, reviewReason: null,
  refundId: "re_1", events: [], refundAttempts: 1, recheckCount: 0, ...over,
});
async function setup(o: Parameters<typeof fake>[0] = {}, c: RefundCase = refundedCase()) {
  const f = fake(o), store = memoryRefundCaseStore(), alerts = memoryRefundAlerts();
  await store.save(c);
  const book: string[] = [];
  const orders: RefundOrderBook = { reopen: async (o2, r) => { book.push(`reopen:${o2}:${r}`); }, settle: async (o2, r) => { book.push(`settle:${o2}:${r}`); } };
  return { f, store, alerts, book, orders };
}

describe("rules: what to do with a case's refunds", () => {
  it("a succeeded refund is final, even next to older failures", () => {
    expect(decideRefundRecovery({ refunds: [rf("re_1", "failed", 1, "unknown"), rf("re_2", "succeeded", 2)], nowMs: T0 })).toMatchObject({ action: "confirmed", refund: { id: "re_2" }, duplicates: [] });
  });
  it("never re-sends while a refund is still in progress", () => {
    expect(decideRefundRecovery({ refunds: [rf("re_1", "failed", 1, "unknown"), rf("re_2", "pending", 2)], nowMs: T0, staffRetry: true }).action).toBe("in_progress");
  });
  it("a card that can no longer receive money goes to staff, not to an automatic re-send", () => {
    for (const reason of ["expired_or_canceled_card", "lost_or_stolen_card", "declined", "charge_for_pending_refund_disputed"]) {
      expect(decideRefundRecovery({ refunds: [rf("re_1", "failed", T0 / 1000 - 9999, reason)], nowMs: T0 }).action).toBe("manual");
    }
  });
  it("a cause that can clear waits 30 minutes, then 6 hours, then stops", () => {
    const at = T0 / 1000;
    expect(decideRefundRecovery({ refunds: [rf("re_1", "failed", at, "insufficient_funds")], nowMs: T0 + 29 * 60_000 })).toMatchObject({ action: "retry_later", attempt: 2, retryAtMs: T0 + 30 * 60_000 });
    expect(decideRefundRecovery({ refunds: [rf("re_1", "failed", at, "insufficient_funds")], nowMs: T0 + 30 * 60_000 })).toMatchObject({ action: "retry", attempt: 2 });
    const two = [rf("re_1", "failed", at - 5000, "unknown"), rf("re_2", "failed", at, "unknown")];
    expect(decideRefundRecovery({ refunds: two, nowMs: T0 + 359 * 60_000 }).action).toBe("retry_later");
    expect(decideRefundRecovery({ refunds: two, nowMs: T0 + 360 * 60_000 })).toMatchObject({ action: "retry", attempt: 3 });
    const three = [...two, rf("re_3", "failed", at + 1, "unknown")];
    expect(decideRefundRecovery({ refunds: three, nowMs: T0 + 10 ** 9, staffRetry: true }).action).toBe("manual");
    expect(REFUND_MAX_ATTEMPTS).toBe(3);
  });
  it("each attempt has its own key and attempt 1 keeps the original one", () => {
    expect(refundAttemptIdempotencyKey("sandbox", "case-late-1", 1)).toBe(buyerRefundIdempotencyKey("sandbox", "case-late-1"));
    expect(refundAttemptIdempotencyKey("sandbox", "case-late-1", 2)).not.toBe(refundAttemptIdempotencyKey("sandbox", "case-late-1", 3));
    expect(refundAttemptIdempotencyKey("live", "case-late-1", 2)).not.toBe(refundAttemptIdempotencyKey("sandbox", "case-late-1", 2));
    expect(() => refundAttemptIdempotencyKey("sandbox", "case-late-1", 4)).toThrow();
  });
  it("a confirmed refund is re-read for 30 days and then left alone", () => {
    expect(nextRefundCheckAt({ status: "refunded", recheckCount: 0, nowMs: T0 })).toBe(new Date(T0 + 3_600_000).toISOString());
    expect(nextRefundCheckAt({ status: "refunded", recheckCount: 6, nowMs: T0 })).toBe(new Date(T0 + 720 * 3_600_000).toISOString());
    expect(nextRefundCheckAt({ status: "refunded", recheckCount: 7, nowMs: T0 })).toBeNull();
    expect(nextRefundCheckAt({ status: "refund_failed", recheckCount: 0, nowMs: T0 })).toBeNull();
  });
  it("only refund notifications that name a case are used", () => {
    expect(refundCaseFromEvent({ type: "refund.failed", data: { object: { metadata: { refund_case: "case-late-1" } } } })).toBe("case-late-1");
    expect(refundCaseFromEvent({ type: "charge.succeeded", data: { object: { metadata: { refund_case: "case-late-1" } } } })).toBeNull();
    expect(refundCaseFromEvent({ type: "refund.failed", data: { object: { metadata: { refund_case: "x'; drop" } } } })).toBeNull();
    expect(refundCaseFromEvent({ type: "refund.failed", data: { object: {} } })).toBeNull();
  });
});

describe("recovery: a refund Stripe fails after accepting it", () => {
  it("a healthy refund stays refunded, alerts nobody and is scheduled for the next look", async () => {
    const { f, store, alerts } = await setup();
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 });
    expect(r).toMatchObject({ action: "confirmed", buyerRefundedCents: 5000, buyerStillOwedCents: 0, alerts: [] });
    expect(r.refundCase).toMatchObject({ status: "refunded", recheckCount: 1, nextCheckAt: new Date(T0 + 6 * 3_600_000).toISOString() });
    expect(alerts.all()).toHaveLength(0);
    expect(f.creates()).toBe(0);
  });

  it("late failure: no longer refunded, staff alerted once, order reopened, seller share stays with the platform, nothing re-sent", async () => {
    const { f, store, alerts, book, orders } = await setup();
    f.failLater("re_1");
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, orders });
    expect(r).toMatchObject({ action: "manual", buyerRefundedCents: 0, buyerStillOwedCents: 5000, sellerShareRecoveredCents: 1425 });
    expect(r.refundCase).toMatchObject({ status: "refund_failed", needsAdminReview: true, manualRefundRequired: true, refundId: "re_1", nextCheckAt: null, reversedCents: 1425, sellerDebtCents: 0 });
    expect(r.alerts).toEqual(["refund_failed_later", "manual_refund_required"]);
    expect(book).toEqual(["reopen:order-1:re_1"]);
    // Checked again (a second notification, a second sweep): same state, no second alert, no second reopen.
    const again = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 1000, orders });
    expect(again.alerts).toEqual([]);
    expect(alerts.all()).toHaveLength(2);
    expect(book).toHaveLength(1);
    expect(f.creates()).toBe(0);
    expect((await store.load("case-late-1"))!.events.filter((e) => e.type === "refund_failed_later")).toHaveLength(1);
  });

  it("staff re-send: exactly one new refund, however often and however concurrently it is pressed", async () => {
    const { f, store, alerts, book, orders } = await setup();
    f.failLater("re_1");
    await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, orders });
    const [a, b] = await Promise.all([
      recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 5000, staffRetry: true, orders }),
      recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 5000, staffRetry: true, orders }),
    ]);
    const c = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 9000, staffRetry: true, orders });
    expect(f.creates()).toBe(1);
    expect(f.refunds.map((r) => r.status)).toEqual(["failed", "succeeded"]);
    expect(f.charge.amount_refunded).toBe(5000);
    for (const r of [a, b, c]) expect(r.refundCase).toMatchObject({ status: "refunded", refundId: "re_2", needsAdminReview: false, manualRefundRequired: false });
    expect(c).toMatchObject({ buyerRefundedCents: 5000, buyerStillOwedCents: 0, sellerShareRecoveredCents: 1425 });
    expect(alerts.all().filter((x) => x.kind === "retry_sent")).toHaveLength(1);
    expect(alerts.all().filter((x) => x.kind === "recovered")).toHaveLength(1);
    expect(book.filter((x) => x.startsWith("settle"))).not.toHaveLength(0);
    expect((await store.load("case-late-1"))!.refundAttempts).toBe(2);
  });

  it("automatic re-send only for a cause that can clear, and only after the wait", async () => {
    const { f, store, alerts } = await setup();
    f.failLater("re_1", "insufficient_funds");
    const failedAt = f.refunds[0]!.created * 1000;
    const early = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: failedAt + 60_000 });
    expect(early).toMatchObject({ action: "retry_later", buyerStillOwedCents: 5000 });
    expect(early.refundCase).toMatchObject({ status: "refund_failed", nextCheckAt: new Date(failedAt + 30 * 60_000).toISOString() });
    expect(f.creates()).toBe(0);
    const due = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: failedAt + 31 * 60_000 });
    expect(due.action).toBe("retry");
    expect(due.refundCase.status).toBe("refunded");
    expect(f.creates()).toBe(1);
  });

  it("the re-sent refund fails too: counted, and after three attempts no further re-send is possible", async () => {
    const { f, store, alerts } = await setup();
    f.failLater("re_1");
    await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    f.failLater("re_2");
    await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 1, staffRetry: true });
    f.failLater("re_3");
    const last = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 2, staffRetry: true });
    expect(f.creates()).toBe(2);
    expect(last).toMatchObject({ action: "manual", buyerRefundedCents: 0, buyerStillOwedCents: 5000 });
    expect(last.refundCase).toMatchObject({ status: "refund_failed", manualRefundRequired: true, refundAttempts: 3 });
    expect(f.charge.amount_refunded).toBe(0);
    expect(alerts.all().filter((x) => x.kind === "refund_failed_later")).toHaveLength(3);
  });

  it("Stripe refuses the re-send: stays failed, staff alerted, looked at again in an hour", async () => {
    const { f, store, alerts } = await setup({ createThrows: "charge_disputed" });
    f.failLater("re_1");
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    expect(r).toMatchObject({ action: "retry_refused", buyerStillOwedCents: 5000 });
    expect(r.refundCase).toMatchObject({ status: "refund_failed", nextCheckAt: new Date(T0 + 3_600_000).toISOString() });
    expect(r.alerts).toContain("retry_failed");
  });

  it("Stripe blocks any further refund to a card whose refund failed: straight to staff, no hourly re-tries, one alert", async () => {
    const { f, store, alerts } = await setup();
    f.failLater("re_1");
    f.stripe.refunds.create = async () => { throw new Error("A previous attempt to refund charge ch_1 to card card_1 failed"); };
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0 + 1, staffRetry: true });
    expect(r).toMatchObject({ action: "manual", buyerStillOwedCents: 5000 });
    expect(r.refundCase).toMatchObject({ status: "refund_failed", manualRefundRequired: true, nextCheckAt: null });
    expect(alerts.all().map((x) => x.kind)).toEqual(["refund_failed_later", "manual_refund_required"]);
  });

  it("refuses to re-send when the payment no longer has that much left to refund", async () => {
    const { f, store, alerts } = await setup();
    f.failLater("re_1");
    f.charge.amount_refunded = 2000; // someone refunded part of it another way
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    expect(r.action).toBe("retry_refused");
    expect(f.creates()).toBe(0);
    expect(r.refundCase.manualRefundRequired).toBe(true);
  });

  it("refuses a record that points at another case's refund or the wrong environment", async () => {
    const a = await setup();
    a.f.refunds[0]!.metadata = { refund_case: "someone-else-1" };
    await expect(recoverRefundCase(a.f.stripe, a.store, a.alerts, { caseKey: "case-late-1", nowMs: T0 })).rejects.toThrow("another case");
    const b = await setup({}, refundedCase({ environment: "live" }));
    await expect(recoverRefundCase(b.f.stripe, b.store, b.alerts, { caseKey: "case-late-1", nowMs: T0 })).rejects.toThrow("environment");
    expect(a.f.creates() + b.f.creates()).toBe(0);
  });

  it("a case whose buyer refund was never sent is left to the reversal-first flow", async () => {
    const { f, store, alerts } = await setup({}, refundedCase({ status: "pending_seller_recovery", refundId: null, needsAdminReview: true, sellerDebtCents: 1425, reversedCents: 0 }));
    const r = await recoverRefundCase(f.stripe, store, alerts, { caseKey: "case-late-1", nowMs: T0, staffRetry: true });
    expect(r.action).toBe("none");
    expect(f.creates()).toBe(0);
    expect((await store.load("case-late-1"))!.status).toBe("pending_seller_recovery");
  });

  it("sweep: reads every due case, survives a broken one, and skips an environment that is not released", async () => {
    const { f, store, alerts } = await setup();
    await store.save(refundedCase({ caseKey: "case-live-01", environment: "live" }));
    f.failLater("re_1");
    const s = await sweepRefundRecovery({
      stripeFor: (env) => (env === "sandbox" ? f.stripe : null), store, alerts, nowMs: T0,
      queue: { due: async () => ["case-late-1", "case-live-01", "case-gone-01"] },
    });
    expect(s).toEqual({ checked: 1, confirmed: 0, failed: 1, retried: 0, waiting: 2, errors: 0 });
    const broken = await sweepRefundRecovery({ stripeFor: () => f.stripe, store, alerts, nowMs: T0, queue: { due: async () => { throw new Error("db down"); } } });
    expect(broken.errors).toBe(1);
  });
});
