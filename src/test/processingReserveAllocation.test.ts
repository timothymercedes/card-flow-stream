import { describe, expect, it } from "vitest";
import { reserveLinesForPayment, reservePaymentDifference } from "@/lib/processingReserveAllocation";

const combined = { environment: "live" as const, paymentIntentId: "pi_1", orders: [{ orderId: "a", buyerProcessingCents: 90 }, { orderId: "b", buyerProcessingCents: 60 }, { orderId: "c", buyerProcessingCents: 54 }] };

describe("Processing Reserve lines for one payment (prepared, not connected)", () => {
  it("records one collected line for a combined payment, never one per order", () => {
    const lines = reserveLinesForPayment(combined);
    expect(lines).toEqual([{ environment: "live", kind: "collected", amountCents: 204, entryKey: "collected:pi_1", paymentIntentId: "pi_1" }]);
  });
  it("gives the same keys on a retry and ignores an order listed twice", () => {
    const again = reserveLinesForPayment({ ...combined, orders: [...combined.orders, { orderId: "a", buyerProcessingCents: 90 }] });
    expect(again).toEqual(reserveLinesForPayment(combined));
  });
  it("records Stripe's actual deduction once, as an expense, and shows the shortfall", () => {
    const lines = reserveLinesForPayment({ ...combined, stripeFee: { cents: 219, chargeId: "ch_1", balanceTransactionId: "txn_1" } });
    expect(lines.map((l) => [l.kind, l.amountCents, l.entryKey])).toEqual([["collected", 204, "collected:pi_1"], ["expense", -219, "expense:txn_1"]]);
    expect(reservePaymentDifference(lines)).toBe(-15);
  });
  it("records nothing collected when the seller paid processing, but still the expense", () => {
    const lines = reserveLinesForPayment({ environment: "live", paymentIntentId: "pi_2", orders: [{ orderId: "x", buyerProcessingCents: 0 }], stripeFee: { cents: 59, chargeId: "ch_2", balanceTransactionId: "txn_2" } });
    expect(lines.map((l) => l.kind)).toEqual(["expense"]);
  });
  it("gives back at most what was collected, once per refund", () => {
    const lines = reserveLinesForPayment({ ...combined, refunds: [{ refundId: "re_1", buyerProcessingCents: 150 }, { refundId: "re_1", buyerProcessingCents: 150 }, { refundId: "re_2", buyerProcessingCents: 150 }] });
    expect(lines.filter((l) => l.kind === "refund").map((l) => [l.amountCents, l.entryKey])).toEqual([[-150, "refund:re_1"], [-54, "refund:re_2"]]);
  });
  it("keeps test payments apart from real ones", () => {
    expect(reserveLinesForPayment({ ...combined, environment: "sandbox" })[0]?.environment).toBe("sandbox");
  });
});
