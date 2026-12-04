import { describe, expect, it } from "vitest";
import { chooseRefundPath, describeCaseOutcome, refundCaseKeyForOrder } from "./refundRouting";
import { databaseRefundCaseStore, RefundStoreUnavailableError, type RefundCaseDb } from "./refundCaseStore.server";
import { dispatchRefund, type DispatchStripe } from "./refundDispatch.server";
import { memoryRefundCaseStore, type RefundCase, type RefundCaseStore } from "./refundOrder.server";

const ORDER = "0a000000-0000-4000-8000-000000000001";
const SELLER = "0b000000-0000-4000-8000-000000000002";

describe("chooseRefundPath", () => {
  it("keeps today's refund for destination charges", () => {
    expect(chooseRefundPath({ destination: "acct_1", transferGroup: null })).toBe("destination");
    expect(chooseRefundPath({ destination: { id: "acct_1" }, transferGroup: `orders_${ORDER}` })).toBe("destination");
  });
  it("uses reversal-first only for payments paid out by separate transfers", () => {
    expect(chooseRefundPath({ transferGroup: `orders_${ORDER}` })).toBe("separate_transfers");
  });
  it("treats anything else as a platform-only payment", () => {
    for (const g of [null, undefined, "", "group_1", "orders_", "ORDERS-1"]) expect(chooseRefundPath({ transferGroup: g })).toBe("platform_only");
  });
});

describe("refund case keys and messages", () => {
  it("is stable per order and refuses non-ids", () => {
    expect(refundCaseKeyForOrder(ORDER)).toBe(`order_${ORDER}`);
    expect(() => refundCaseKeyForOrder("1 or 1=1")).toThrow();
  });
  it("only says refunded when the case is refunded", () => {
    expect(describeCaseOutcome("refunded")).toEqual({ refunded: true });
    for (const s of ["refund_pending", "pending_seller_recovery"] as const) {
      const o = describeCaseOutcome(s);
      expect(o.refunded).toBe(false);
      expect(o).toMatchObject({ pending: true });
    }
  });
});

const sampleCase = (over: Partial<RefundCase> = {}): RefundCase => ({
  caseKey: `order_${ORDER}`, orderId: ORDER, sellerId: SELLER, environment: "sandbox", status: "pending_seller_recovery",
  refundCents: 6000, reversedCents: 0, sellerDebtCents: 5415, sellerNegativeBalanceCents: 0, keepReview: false,
  needsAdminReview: true, reviewReason: "seller share not taken back", refundId: null, events: [{ at: "t", type: "x", detail: "y" }], ...over,
});

describe("databaseRefundCaseStore", () => {
  it("round-trips a case through the table shape", async () => {
    const rows = new Map<string, any>();
    const db: RefundCaseDb = {
      selectCase: async (k) => ({ data: rows.get(k) ?? null, error: null }),
      upsertCase: async (r) => { rows.set(r.case_key, r); return { error: null }; },
    };
    const store = databaseRefundCaseStore(db);
    expect(await store.load(`order_${ORDER}`)).toBeNull();
    await store.save(sampleCase());
    expect(rows.get(`order_${ORDER}`)).toMatchObject({ seller_debt_cents: 5415, needs_admin_review: true, status: "pending_seller_recovery", stripe_refund_id: null });
    expect(await store.load(`order_${ORDER}`)).toMatchObject({ ...sampleCase(), refundAttempts: 0, recheckCount: 0, nextCheckAt: null, manualRefundRequired: false });
  });
  it("fails closed when the table is not installed", async () => {
    for (const code of ["42P01", "PGRST205"]) {
      const db: RefundCaseDb = { selectCase: async () => ({ data: null, error: { code } }), upsertCase: async () => ({ error: { code } }) };
      const store = databaseRefundCaseStore(db);
      await expect(store.load("order_x")).rejects.toBeInstanceOf(RefundStoreUnavailableError);
      await expect(store.save(sampleCase())).rejects.toBeInstanceOf(RefundStoreUnavailableError);
    }
  });
  it("never treats a read or write error as 'no case'", async () => {
    const db: RefundCaseDb = { selectCase: async () => ({ data: null, error: { code: "57014" } }), upsertCase: async () => ({ error: { code: "23514" } }) };
    const store = databaseRefundCaseStore(db);
    await expect(store.load("order_x")).rejects.toThrow("could not be read");
    await expect(store.save(sampleCase())).rejects.toThrow("could not be saved");
  });
  it("caps the stored notes", async () => {
    let saved: any;
    const db: RefundCaseDb = { selectCase: async () => ({ data: null, error: null }), upsertCase: async (r) => { saved = r; return { error: null }; } };
    await databaseRefundCaseStore(db).save(sampleCase({ events: Array.from({ length: 450 }, (_, i) => ({ at: "t", type: "n", detail: String(i) })) }));
    expect(saved.events).toHaveLength(200);
    expect(saved.events.at(-1).detail).toBe("449");
  });
});

/** Stripe stand-in: $100.00 charge; seller already received $95.00 by a separate transfer. */
function fakeStripe(o: { destination?: string; group?: string | null; livemode?: boolean; reversalFails?: boolean } = {}) {
  const calls: string[] = [];
  const live = o.livemode ?? false;
  const transfer = { id: "tr_1", amount: 9500, amount_reversed: 0, created: 1, source_transaction: "ch_1", destination: "acct_s" };
  const refunds: { id: string; status: string; amount: number; metadata: Record<string, string> }[] = [];
  const stripe: DispatchStripe = {
    paymentIntents: { retrieve: async (id) => { calls.push("pi.retrieve"); return { id, livemode: live, latest_charge: "ch_1", transfer_group: o.group === undefined ? `orders_${ORDER}` : o.group, transfer_data: o.destination ? { destination: o.destination } : null }; } },
    charges: { retrieve: async () => ({ id: "ch_1", amount: 10000, amount_refunded: 0, livemode: live, transfer_group: o.group === undefined ? `orders_${ORDER}` : o.group }) },
    transfers: {
      list: async () => ({ data: [{ ...transfer }], has_more: false }),
      createReversal: async (_id, p) => {
        if (o.reversalFails) { calls.push("reversal-refused"); throw Object.assign(new Error("Insufficient funds"), { code: "balance_insufficient" }); }
        transfer.amount_reversed += p.amount; calls.push(`reversal:${p.amount}`); return { id: "trr_1", amount: p.amount };
      },
    },
    refunds: {
      list: async () => ({ data: refunds.map((r) => ({ ...r })), has_more: false }),
      create: async (p) => { const r = { id: "re_1", status: "succeeded", amount: p.amount, metadata: p.metadata ?? {} }; refunds.push(r); calls.push(`refund:${p.amount}`); return r; },
      retrieve: async (id) => refunds.find((r) => r.id === id)!,
    },
  };
  return { stripe, calls };
}
const run = (s: ReturnType<typeof fakeStripe>, store: RefundCaseStore = memoryRefundCaseStore(), released = false) =>
  dispatchRefund({ stripe: s.stripe, store, order: { id: ORDER, seller_id: SELLER }, paymentIntentId: "pi_1", liveSeparateTransfersReleased: released });

describe("dispatchRefund (what the Refund button runs)", () => {
  it("leaves today's destination-charge refunds to the existing call, with no reversal or refund here", async () => {
    const s = fakeStripe({ destination: "acct_s" });
    expect(await run(s)).toEqual({ kind: "legacy" });
    expect(s.calls).toEqual(["pi.retrieve"]);
  });
  it("leaves platform-only payments to the existing call", async () => {
    const s = fakeStripe({ group: null });
    expect(await run(s)).toEqual({ kind: "legacy" });
  });
  it("takes the seller's share back before refunding the buyer on a separate-transfer payment", async () => {
    const s = fakeStripe();
    const r = await run(s);
    expect(r).toMatchObject({ kind: "case", refundCase: { status: "refunded", refundCents: 10000, reversedCents: 9500, sellerDebtCents: 0 } });
    expect(s.calls.indexOf("reversal:9500")).toBeGreaterThan(-1);
    expect(s.calls.indexOf("reversal:9500")).toBeLessThan(s.calls.indexOf("refund:10000"));
  });
  it("does not refund the buyer when the seller's share cannot be taken back; the debt is recorded", async () => {
    const s = fakeStripe({ reversalFails: true }); const store = memoryRefundCaseStore();
    const r = await run(s, store);
    expect(r).toMatchObject({ kind: "case", refundCase: { status: "pending_seller_recovery", sellerDebtCents: 9500, needsAdminReview: true, refundId: null } });
    expect(s.calls.some((c) => c.startsWith("refund:"))).toBe(false);
    expect(store.all()).toHaveLength(1);
  });
  it("pressing Refund twice never reverses or refunds twice", async () => {
    const s = fakeStripe(); const store = memoryRefundCaseStore();
    await run(s, store); await run(s, store);
    expect(s.calls.filter((c) => c.startsWith("reversal:"))).toHaveLength(1);
    expect(s.calls.filter((c) => c.startsWith("refund:"))).toHaveLength(1);
  });
  it("refuses, with nothing sent to Stripe, when refund records are not installed", async () => {
    const s = fakeStripe();
    const store = databaseRefundCaseStore({ selectCase: async () => ({ data: null, error: { code: "PGRST205" } }), upsertCase: async () => ({ error: { code: "PGRST205" } }) });
    const r = await run(s, store);
    expect(r.kind).toBe("refused");
    expect(s.calls).toEqual(["pi.retrieve"]);
  });
  it("refuses a real-money separate-transfer refund until the owner releases it", async () => {
    const s = fakeStripe({ livemode: true });
    expect((await run(s)).kind).toBe("refused");
    expect(s.calls).toEqual(["pi.retrieve"]);
    expect((await run(fakeStripe({ livemode: true }), memoryRefundCaseStore(), true)).kind).toBe("case");
  });
  it("refuses when the order has no seller on record", async () => {
    const s = fakeStripe();
    const r = await dispatchRefund({ stripe: s.stripe, store: memoryRefundCaseStore(), order: { id: ORDER, seller_id: null }, paymentIntentId: "pi_1", liveSeparateTransfersReleased: false });
    expect(r.kind).toBe("refused");
  });
});
