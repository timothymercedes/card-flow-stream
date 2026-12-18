import { describe, expect, it } from "vitest";
import { planRefund, reserveCents, reserveProtected } from "./refundOrder";
import { memoryRefundCaseStore, refundWithReversalFirst, type RefundStripe } from "./refundOrder.server";

/** In-memory Stripe: one $100.00 charge, seller net $95.00, releases of $9.50 then $19.00. */
function fakeStripe(o: { transfers?: [string, number][]; reversalFails?: (id: string, call: number) => boolean; refundStatus?: string; refundThrows?: boolean; sellerBalance?: number; negativeAllowed?: boolean } = {}) {
  const calls: string[] = [];
  const charge = { id: "ch_1", amount: 10000, amount_refunded: 0, livemode: false, transfer_group: "g1" };
  const transfers = (o.transfers ?? [["tr_10", 950], ["tr_30", 1900]]).map(([id, amount], i) => ({ id, amount, amount_reversed: 0, created: 100 + i, source_transaction: "ch_1", destination: "acct_seller" }));
  const refunds: { id: string; status: string; amount: number; metadata: Record<string, string> }[] = [];
  const seen = new Map<string, unknown>();
  let balance = o.sellerBalance ?? Infinity, reversalCalls = 0;
  const once = <T,>(key: string | undefined, make: () => T): T => { if (key && seen.has(key)) return seen.get(key) as T; const v = make(); if (key) seen.set(key, v); return v; };
  const stripe: RefundStripe = {
    paymentIntents: { retrieve: async (id) => ({ id, livemode: false, latest_charge: "ch_1", transfer_group: "g1" }) },
    charges: { retrieve: async () => ({ ...charge }) },
    transfers: {
      list: async () => ({ data: transfers.map((t) => ({ ...t })), has_more: false }),
      createReversal: async (id, p, opt) => once(opt?.idempotencyKey, () => {
        reversalCalls++;
        const t = transfers.find((x) => x.id === id)!;
        if (o.reversalFails?.(id, reversalCalls) || p.amount > balance) { calls.push(`reversal-refused:${id}`); throw Object.assign(new Error("Insufficient funds"), { code: "balance_insufficient" }); }
        if (p.amount > t.amount - t.amount_reversed) throw new Error("over reversal");
        t.amount_reversed += p.amount; balance -= p.amount; calls.push(`reversal:${id}:${p.amount}`);
        return { id: `trr_${reversalCalls}`, amount: p.amount };
      }),
    },
    refunds: {
      list: async () => ({ data: refunds.map((r) => ({ ...r })), has_more: false }),
      create: async (p, opt) => once(opt?.idempotencyKey, () => {
        if (o.refundThrows) { calls.push("refund-refused"); throw Object.assign(new Error("no balance"), { code: "balance_insufficient" }); }
        if (p.amount > charge.amount - charge.amount_refunded) throw new Error("over refund");
        const r = { id: `re_${refunds.length + 1}`, status: o.refundStatus ?? "succeeded", amount: p.amount, metadata: p.metadata ?? {} };
        refunds.push(r); if (r.status === "succeeded") charge.amount_refunded += p.amount; calls.push(`refund:${p.amount}`);
        return { ...r };
      }),
      retrieve: async (id) => ({ ...refunds.find((r) => r.id === id)! }),
    },
    ...(o.negativeAllowed ? { balance: { retrieve: async () => ({ available: [{ amount: -transfers.reduce((n, t) => n + t.amount_reversed, 0), currency: "usd" }], pending: [] }) } } : {}),
  };
  return { stripe, calls, charge, transfers, refunds, o, addBalance: (n: number) => { balance += n; } };
}
const base = { environment: "sandbox" as const, orderId: "order-1", sellerId: "seller-1", paymentIntentId: "pi_1", sellerAccountId: "acct_seller", sellerNetCents: 9500 };
const kept = (f: ReturnType<typeof fakeStripe>) => f.transfers.reduce((n, t) => n + t.amount - t.amount_reversed, 0);

describe("refund after the seller was paid", () => {
  it("partial refund: reverses the exact seller share first, then refunds the buyer", async () => {
    const f = fakeStripe(), store = memoryRefundCaseStore();
    const c = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-partial", refundCents: 4000 });
    expect(f.calls).toEqual(["reversal:tr_30:1140", "refund:4000"]); // 40% of $28.50 released = $11.40
    expect(c).toMatchObject({ status: "refunded", reversedCents: 1140, sellerDebtCents: 0, needsAdminReview: false });
  });

  it("full refund: takes back every released cent before the buyer refund", async () => {
    const f = fakeStripe();
    const c = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-full-1" });
    expect(f.calls).toEqual(["reversal:tr_30:1900", "reversal:tr_10:950", "refund:10000"]);
    expect(c.status).toBe("refunded"); expect(kept(f)).toBe(0);
  });

  it("repeated partial refunds add up to the exact share, never more", async () => {
    const f = fakeStripe(), store = memoryRefundCaseStore();
    await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-rep-1", refundCents: 4000 });
    await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-rep-2", refundCents: 3000 });
    expect(2850 - kept(f)).toBe(1995); // 70% of $28.50
    await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-rep-3" });
    expect(kept(f)).toBe(0); expect(f.charge.amount_refunded).toBe(10000);
  });

  it("a retry never reverses or refunds twice", async () => {
    const f = fakeStripe(), store = memoryRefundCaseStore();
    const input = { ...base, caseKey: "case-retry-1", refundCents: 4000 };
    await refundWithReversalFirst(f.stripe, store, input);
    const again = await refundWithReversalFirst(f.stripe, store, input);
    // Even with the saved case lost, Stripe's own records stop a second run.
    const lost = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), input);
    expect(f.calls).toEqual(["reversal:tr_30:1140", "refund:4000"]);
    expect(again.status).toBe("refunded"); expect(lost.status).toBe("refunded"); expect(f.charge.amount_refunded).toBe(4000);
  });

  it("refuses a refund larger than what is left, changing nothing", async () => {
    const f = fakeStripe();
    await expect(refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-over-1", refundCents: 10001 })).rejects.toThrow(/exceeds/);
    expect(f.calls).toEqual([]);
  });

  it("seller has no balance: no buyer refund, debt recorded, flagged for staff, refund stays pending", async () => {
    const f = fakeStripe({ sellerBalance: 0 }), store = memoryRefundCaseStore();
    const c = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-broke-1" });
    expect(c).toMatchObject({ status: "pending_seller_recovery", sellerDebtCents: 2850, reversedCents: 0, needsAdminReview: true, refundId: null });
    expect(f.calls.some((x) => x.startsWith("refund:"))).toBe(false); expect(f.charge.amount_refunded).toBe(0);
    // Retrying while the seller still has nothing changes nothing and never duplicates.
    const again = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-broke-1" });
    expect(again.status).toBe("pending_seller_recovery"); expect(f.refunds).toHaveLength(0);
  });

  it("partly failed reversal: keeps what was taken back, owes the rest, and finishes on retry once funds exist", async () => {
    const f = fakeStripe({ sellerBalance: 1900 }), store = memoryRefundCaseStore();
    const c = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-part-1" });
    expect(c).toMatchObject({ status: "pending_seller_recovery", reversedCents: 1900, sellerDebtCents: 950, needsAdminReview: true });
    expect(f.charge.amount_refunded).toBe(0);
    f.addBalance(950);
    const done = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-part-1" });
    expect(done).toMatchObject({ status: "refunded", reversedCents: 2850, sellerDebtCents: 0, needsAdminReview: false });
    expect(f.calls.filter((x) => x.startsWith("reversal:"))).toEqual(["reversal:tr_30:1900", "reversal:tr_10:950"]);
    expect(f.calls.filter((x) => x.startsWith("refund:"))).toEqual(["refund:10000"]);
  });

  it("Stripe accepts a take-back the seller cannot cover: buyer refunded, shortfall recorded and flagged", async () => {
    const f = fakeStripe({ negativeAllowed: true });
    const c = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-neg-1" });
    expect(c).toMatchObject({ status: "refunded", sellerNegativeBalanceCents: 2850, needsAdminReview: true });
  });

  it("is not marked refunded while Stripe has not confirmed the refund", async () => {
    const f = fakeStripe({ refundStatus: "pending" }), store = memoryRefundCaseStore();
    const c = await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-pend-1" });
    expect(c.status).toBe("refund_pending");
    f.refunds[0]!.status = "succeeded";
    expect((await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-pend-1" })).status).toBe("refunded");
    expect(f.refunds).toHaveLength(1);
  });

  it("buyer refund refused by Stripe: pending and flagged, never reported as refunded", async () => {
    const f = fakeStripe({ refundThrows: true });
    const c = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-rfail-1" });
    expect(c).toMatchObject({ status: "refund_pending", needsAdminReview: true, sellerDebtCents: 0, reversedCents: 2850 });
  });

  it("refund before any release needs no seller money", async () => {
    const f = fakeStripe({ transfers: [] });
    const c = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-none-1" });
    expect(f.calls).toEqual(["refund:10000"]); expect(c.status).toBe("refunded");
  });

  it("stops when a transfer went to a different account or the payment is from another environment", async () => {
    const f = fakeStripe();
    await expect(refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-acct-1", sellerAccountId: "acct_other" })).rejects.toThrow(/different account/);
    await expect(refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-live-1", environment: "live" })).rejects.toThrow(/environment/);
    expect(f.calls).toEqual([]);
  });

  it("one case cannot be reused for another order or a different amount", async () => {
    const f = fakeStripe({ sellerBalance: 0 }), store = memoryRefundCaseStore();
    await refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-bind-1", refundCents: 4000 });
    await expect(refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-bind-1", orderId: "order-2", refundCents: 4000 })).rejects.toThrow(/another order/);
    await expect(refundWithReversalFirst(f.stripe, store, { ...base, caseKey: "case-bind-1", refundCents: 5000 })).rejects.toThrow(/amount changed/);
  });
});

describe("permanent 5% reserve", () => {
  it("is 5% of seller earnings and never part of what is released", () => {
    expect(reserveCents(9500)).toBe(475);
    expect(reserveProtected(9500, 9025)).toBe(true);
    expect(reserveProtected(9500, 9026)).toBe(false);
    // 100% rule: a fully released order is normal; only more than the earnings is flagged.
    expect(reserveProtected(9500, 9500, true)).toBe(true);
    expect(reserveProtected(9500, 9501, true)).toBe(false);
  });
  it("a refund only ever takes money back; it never plans more than was released", () => {
    const p = planRefund({ chargeCents: 10000, alreadyRefundedCents: 0, refundCents: 10000, transfers: [{ id: "t", amountCents: 9025, reversedCents: 0, created: 1 }] });
    expect(p.reversalCents).toBe(9025);
  });
  it("flags a release above 95% for staff", async () => {
    const f = fakeStripe({ transfers: [["tr_all", 9500]] });
    const c = await refundWithReversalFirst(f.stripe, memoryRefundCaseStore(), { ...base, caseKey: "case-resv-1", refundCents: 1000 });
    expect(c.events.some((e) => e.type === "admin_review_flagged" && /95%/.test(e.detail))).toBe(true);
  });
});
