import { describe, expect, it } from "vitest";
import { syncProcessingReserve, type ReserveCharge, type ReserveOrder, type ReserveSyncDeps } from "@/lib/processingReserveSync.server";
import type { ReserveLine } from "@/lib/processingReserveAllocation";

const order = (id: string, pi: string, buyer: number | null, charge = `ch_${pi}`): ReserveOrder => ({ id, stripe_payment_intent_id: pi, stripe_charge_id: charge, buyer_processing_fee_cents: buyer });
const charge = (pi: string, extra: Partial<ReserveCharge> = {}): ReserveCharge => ({ id: `ch_${pi}`, livemode: true, succeeded: true, amountCents: 10_000, paymentIntentId: pi, feeCents: 320, balanceTransactionId: `txn_${pi}`, availableOn: 1_800_000_000, refunds: [], ...extra });

function book(orders: ReserveOrder[], charges: Record<string, ReserveCharge | null>) {
  const lines = new Map<string, ReserveLine>(); let reads = 0;
  const deps: ReserveSyncDeps = {
    orders: async () => orders,
    charge: async (id) => { reads += 1; const c = charges[id]; if (c === undefined) throw new Error("No such charge"); return c; },
    record: async (line) => { const key = `${line.environment}|${line.entryKey}`; if (lines.has(key)) return false; lines.set(key, line); return true; },
  };
  return { deps, lines, reads: () => reads };
}
const run = (deps: ReserveSyncDeps) => syncProcessingReserve(deps, { sinceDays: 7, limit: 200 });

describe("Processing Reserve: recording settled payments", () => {
  it("records what the buyer paid and what Stripe deducted, once, however often it runs", async () => {
    const b = book([order("o1", "pi_1", 329)], { ch_pi_1: charge("pi_1") });
    expect(await run(b.deps)).toEqual({ payments: 1, added: 2, alreadyRecorded: 0, waiting: 0, unreadable: 0, complete: 0 });
    expect(await run(b.deps)).toEqual({ payments: 1, added: 0, alreadyRecorded: 2, waiting: 0, unreadable: 0, complete: 0 });
    expect([...b.lines.values()].map((l) => [l.kind, l.amountCents])).toEqual([["collected", 329], ["expense", -320]]);
  });
  it("charges a combined payment's fixed amount once: several orders, one collected line, one Stripe deduction", async () => {
    const b = book([order("o1", "pi_2", 329), order("o2", "pi_2", 0), order("o3", "pi_2", 0)], { ch_pi_2: charge("pi_2") });
    await run(b.deps);
    expect([...b.lines.values()].filter((l) => l.kind === "collected")).toHaveLength(1);
    expect([...b.lines.values()].filter((l) => l.kind === "expense")).toHaveLength(1);
    expect(b.reads()).toBe(1);
  });
  it("leaves out payments where the seller or the company bears processing, without asking Stripe", async () => {
    const b = book([order("o1", "pi_3", 0), order("o2", "pi_4", null)], {});
    expect(await run(b.deps)).toEqual({ payments: 0, added: 0, alreadyRecorded: 0, waiting: 0, unreadable: 0, complete: 0 });
    expect(b.reads()).toBe(0);
  });
  it("keeps real and test payments apart by Stripe's own answer", async () => {
    const b = book([order("o1", "pi_5", 100), order("o2", "pi_6", 100)], { ch_pi_5: charge("pi_5"), ch_pi_6: charge("pi_6", { livemode: false }) });
    await run(b.deps);
    expect([...b.lines.values()].map((l) => l.environment).sort()).toEqual(["live", "live", "sandbox", "sandbox"]);
  });
  it("records nothing for a charge that cannot be read, belongs to another payment, or is not settled yet", async () => {
    const b = book(
      [order("o1", "pi_7", 100), order("o2", "pi_8", 100), order("o3", "pi_9", 100), order("o4", "pi_10", 100), order("o5", "pi_11", 100)],
      { ch_pi_7: null, ch_pi_8: charge("pi_other", { id: "ch_pi_8" }), ch_pi_9: charge("pi_9", { feeCents: null, balanceTransactionId: null }), ch_pi_10: charge("pi_10", { succeeded: false }) },
    );
    expect(await run(b.deps)).toEqual({ payments: 5, added: 0, alreadyRecorded: 0, waiting: 2, unreadable: 3, complete: 0 });
    expect(b.lines.size).toBe(0);
  });
  it("gives back buyer-paid processing in step with refunds, never more than was collected", async () => {
    const full = book([order("o1", "pi_12", 300)], { ch_pi_12: charge("pi_12", { refunds: [{ id: "re_1", amountCents: 10_000 }] }) });
    await run(full.deps);
    expect([...full.lines.values()].map((l) => [l.kind, l.amountCents])).toEqual([["collected", 300], ["expense", -320], ["refund", -300]]);
    const parts = book([order("o1", "pi_13", 300)], { ch_pi_13: charge("pi_13", { refunds: [{ id: "re_2", amountCents: 6_000 }, { id: "re_3", amountCents: 6_000 }] }) });
    await run(parts.deps);
    const refunded = [...parts.lines.values()].filter((l) => l.kind === "refund").reduce((s, l) => s + l.amountCents, 0);
    expect(refunded).toBe(-300);
    // Stripe keeps its fee on a refund, so the expense line stays.
    expect([...parts.lines.values()].some((l) => l.kind === "expense" && l.amountCents === -320)).toBe(true);
  });
  it("with many payments, Stripe is asked only about payments that still have something to record", async () => {
    const orders: ReserveOrder[] = [], charges: Record<string, ReserveCharge> = {};
    for (let i = 0; i < 500; i++) {
      orders.push({ id: `o${i}`, stripe_payment_intent_id: `pi_${i}`, stripe_charge_id: `ch_${i}`, buyer_processing_fee_cents: 59 });
      charges[`ch_${i}`] = { id: `ch_${i}`, livemode: true, succeeded: true, amountCents: 1059, paymentIntentId: `pi_${i}`, feeCents: 61, balanceTransactionId: `txn_${i}`, availableOn: 1_800_000_000, refunds: [] };
    }
    const b = book(orders, charges);
    b.deps.settled = async (ids) => new Set(ids.filter((id) => b.lines.has(`live|collected:${id}`) && [...b.lines.values()].some((l) => l.kind === "expense" && l.paymentIntentId === id)));
    const first = await syncProcessingReserve(b.deps, { sinceDays: 7, limit: 1000 });
    expect(first).toMatchObject({ payments: 500, added: 1000, complete: 0 });
    expect(b.reads()).toBe(500);
    // Next day: nothing new. No Stripe read at all, and no line added.
    const second = await syncProcessingReserve(b.deps, { sinceDays: 7, limit: 1000 });
    expect(second).toMatchObject({ payments: 500, added: 0, complete: 500 });
    expect(b.reads()).toBe(500);
    // One of them is refunded later: only that payment is read again, and only its refund line is added.
    orders[7]!.refunded_at = "2026-12-30T00:00:00Z";
    charges["ch_7"]!.refunds = [{ id: "re_7", amountCents: 1059 }];
    const third = await syncProcessingReserve(b.deps, { sinceDays: 7, limit: 1000 });
    expect(third).toMatchObject({ added: 1, complete: 499 });
    expect(b.reads()).toBe(501);
    expect(b.lines.size).toBe(1001);
  });
  it("if the record book cannot be read, every payment is checked the long way and nothing is skipped", async () => {
    const b = book([{ id: "o1", stripe_payment_intent_id: "pi_1", stripe_charge_id: "ch_1", buyer_processing_fee_cents: 59 }], { ch_1: { id: "ch_1", livemode: false, succeeded: true, amountCents: 1059, paymentIntentId: "pi_1", feeCents: 61, balanceTransactionId: "txn_1", availableOn: null, refunds: [] } });
    b.deps.settled = async () => { throw new Error("unreadable"); };
    expect(await run(b.deps)).toMatchObject({ added: 2, complete: 0 });
    expect(await run(b.deps)).toMatchObject({ added: 0, alreadyRecorded: 2, complete: 0 });
  });
});
