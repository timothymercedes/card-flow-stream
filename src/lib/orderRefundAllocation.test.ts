import { describe, expect, it } from "vitest";
import { allocatedShares, planOrderRefund, reconcileRefundNotice, type ProviderRefund } from "./orderRefundAllocation";

// The reported case: one $39.52 payment covering a $31.20 order and an $8.32 order.
const A = { id: "a", final_charged_total_cents: 3120, seller_payout_amount: 22.3 };
const B = { id: "b", final_charged_total_cents: 832, seller_payout_amount: 7.6 };
const base = { orders: [A, B], chargeCents: 3952, chargeRefundedCents: 0, refunds: [] as ProviderRefund[], routing: null };
const rf = (id: string, amountCents: number, orderId: string | null, status = "succeeded"): ProviderRefund => ({ id, amountCents, status, orderId });

describe("refunding one order of a payment that covers several", () => {
  it("returns only that order's own share of the $39.52 payment", () => {
    expect(planOrderRefund({ ...base, orderId: "b" })).toMatchObject({ kind: "refund", refundCents: 832, returnKeptCents: 0 });
    expect(planOrderRefund({ ...base, orderId: "a" })).toMatchObject({ kind: "refund", refundCents: 3120 });
  });
  it("refunds both orders one after the other for exactly the whole charge and no more", () => {
    const afterB = { ...base, chargeRefundedCents: 832, refunds: [rf("r1", 832, "b")] };
    expect(planOrderRefund({ ...afterB, orderId: "a" })).toMatchObject({ kind: "refund", refundCents: 3120 });
    expect(planOrderRefund({ ...afterB, orderId: "b" })).toMatchObject({ kind: "already", refundIds: ["r1"] });
  });
  it("counts a refund still on its way, so a second press cannot send the share twice", () => {
    expect(planOrderRefund({ ...base, orderId: "b", refunds: [rf("r1", 832, "b", "pending")] }).kind).toBe("already");
  });
  it("sends again after a failed provider refund", () => {
    expect(planOrderRefund({ ...base, orderId: "b", refunds: [rf("r1", 832, "b", "failed")] })).toMatchObject({ kind: "refund", refundCents: 832 });
  });
  it("returns only what is left of an order that was partly refunded", () => {
    expect(planOrderRefund({ ...base, orderId: "a", chargeRefundedCents: 1000, refunds: [rf("r1", 1000, "a")] })).toMatchObject({ kind: "refund", refundCents: 2120 });
  });
  it("refuses instead of guessing when the recorded shares do not add up to the charge", () => {
    expect(planOrderRefund({ ...base, orderId: "b", chargeCents: 4000 }).kind).toBe("refused");
    expect(planOrderRefund({ ...base, orderId: "b", orders: [A, { id: "b", final_charged_total_cents: 0 }] }).kind).toBe("refused");
  });
  it("refuses when less is left at the provider than the order's share", () => {
    expect(planOrderRefund({ ...base, orderId: "a", chargeRefundedCents: 3952, refunds: [rf("old", 3952, "b")] }).kind).toBe("refused");
  });
  // Real-sale model: the seller is sent the whole $39.52 and PullBid Live takes its $9.62 back out ($8.90 + $0.72).
  const routing = { feeCents: 962, feeRefundedCents: 0, feeRefundedForOrderCents: 0 };
  it("hands back exactly what PullBid Live kept for that order, so the seller loses only that order's earnings", () => {
    expect(planOrderRefund({ ...base, orderId: "b", routing })).toMatchObject({ refundCents: 832, returnKeptCents: 72, keptBasis: "recorded" });
    expect(planOrderRefund({ ...base, orderId: "a", routing })).toMatchObject({ refundCents: 3120, returnKeptCents: 890 });
  });
  it("uses the same proportion of the kept amount when the records do not add up to it, and never more than is left", () => {
    const odd = { feeCents: 1000, feeRefundedCents: 0, feeRefundedForOrderCents: 0 };
    expect(planOrderRefund({ ...base, orderId: "b", routing: odd })).toMatchObject({ returnKeptCents: Math.floor((1000 * 832) / 3952), keptBasis: "proportional" });
    expect(planOrderRefund({ ...base, orderId: "a", routing: { feeCents: 962, feeRefundedCents: 900, feeRefundedForOrderCents: 0 } })).toMatchObject({ returnKeptCents: 62 });
  });
  it("finishes the kept-amount step on a retry after the refund went through, and never repeats it", () => {
    const sent = { ...base, orderId: "b", chargeRefundedCents: 832, refunds: [rf("r1", 832, "b")] };
    expect(planOrderRefund({ ...sent, routing })).toMatchObject({ kind: "already", returnKeptCents: 72 });
    expect(planOrderRefund({ ...sent, routing: { feeCents: 962, feeRefundedCents: 72, feeRefundedForOrderCents: 72 } })).toMatchObject({ kind: "already", returnKeptCents: 0 });
  });
  it("gives a payment with one order the whole charge as its share", () => {
    expect(allocatedShares([{ id: "x", final_charged_total_cents: 0 }], 3226)?.get("x")).toBe(3226);
  });
});

describe("the provider's refund notice", () => {
  const n = { orders: [A, B], chargeCents: 3952, chargeFullyRefunded: false };
  it("marks only the refunded order and leaves its sibling paid", () => {
    expect(reconcileRefundNotice({ ...n, chargeRefundedCents: 832, refunds: [rf("r1", 832, "b")] })).toEqual({ fullyRefunded: ["b"], partly: [], unattributedCents: 0, needsReview: false });
  });
  it("marks every order once the whole payment is back", () => {
    expect(reconcileRefundNotice({ ...n, chargeRefundedCents: 3952, chargeFullyRefunded: true, refunds: [rf("r1", 832, "b"), rf("r2", 3120, "a")] }).fullyRefunded).toEqual(["a", "b"]);
  });
  it("changes no order for a part refund made outside the app that names no order, and flags it", () => {
    expect(reconcileRefundNotice({ ...n, chargeRefundedCents: 500, refunds: [rf("r1", 500, null)] })).toEqual({ fullyRefunded: [], partly: [], unattributedCents: 500, needsReview: true });
  });
  it("ignores refunds the provider has not confirmed", () => {
    expect(reconcileRefundNotice({ ...n, chargeRefundedCents: 0, refunds: [rf("r1", 832, "b", "pending")] }).fullyRefunded).toEqual([]);
  });
  it("records a part refund on a single-order payment against that order", () => {
    expect(reconcileRefundNotice({ orders: [A], chargeCents: 3120, chargeRefundedCents: 500, chargeFullyRefunded: false, refunds: [rf("r1", 500, null)] }).partly).toEqual([{ id: "a", cents: 500 }]);
  });
});
