import { describe, expect, it } from "vitest";
import { orderReturnOpen, returnDeliveryTime, returnPostagePayer, returnRefundDue, returnRefundTargetCents, returnRequestDeadline, returnRequestProblem } from "@/lib/orderReturns";

const deliveredAt = "2026-12-30T12:00:00.000Z";
const delivered = { status: "delivered", payment_status: "paid", shipping_status: "delivered", carrier_delivered_at: deliveredAt } as const;
const at = (hours: number) => Date.parse(deliveredAt) + hours * 3_600_000;

describe("delivered-order return window", () => {
  it("allows a paid delivered order for exactly three days", () => {
    expect(returnRequestProblem(delivered, at(0))).toBeNull();
    expect(returnRequestProblem(delivered, at(72))).toBeNull();
    expect(returnRequestDeadline(delivered)).toBe("2027-01-02T12:00:00.000Z");
  });
  it("closes after three days and never before delivery is confirmed", () => {
    expect(returnRequestProblem(delivered, at(72) + 1)).toBe("The 3-day return window has closed.");
    expect(returnRequestProblem({ ...delivered, carrier_delivered_at: null, delivered_at: null, buyer_received_at: null }, at(0))).toBe("Delivery has not been confirmed yet.");
  });
  it("uses the first delivery record so a later update cannot extend the window", () => {
    const order = { ...delivered, carrier_delivered_at: deliveredAt, delivered_at: "2027-01-01T12:00:00.000Z", buyer_received_at: "2026-12-30T18:00:00.000Z" };
    expect(returnDeliveryTime(order)).toBe(Date.parse(deliveredAt));
    expect(returnRequestProblem(order, at(72) + 1)).toContain("window has closed");
  });
  it("does not turn unpaid, cancelled or refunded orders into returns", () => {
    expect(returnRequestProblem({ ...delivered, payment_status: "awaiting_payment" }, at(0))).toContain("paid");
    expect(returnRequestProblem({ ...delivered, status: "cancelled" }, at(0))).toContain("closed");
    expect(returnRequestProblem({ ...delivered, status: "refunded" }, at(0))).toContain("closed");
  });
});

describe("return postage and refund timing", () => {
  it("the buyer pays even when the seller sent a wrong or damaged item", () => {
    expect(returnPostagePayer({ sellerAtFault: false })).toBe("buyer");
    expect(returnPostagePayer({ sellerAtFault: true })).toBe("buyer");
  });
  it("subtracts only the return label in whole cents", () => {
    expect(returnRefundTargetCents({ chargedCents: 3_740, postageCents: 475 })).toBe(3_265);
    expect(returnRefundTargetCents({ chargedCents: 1_000, postageCents: 1_000 })).toBe(0);
    expect(() => returnRefundTargetCents({ chargedCents: 1_000, postageCents: 1_001 })).toThrow("Staff review");
    expect(() => returnRefundTargetCents({ chargedCents: 1_000, postageCents: 4.5 })).toThrow("whole cents");
  });
  it("a refund is due only after carrier delivery back to the seller and not twice", () => {
    const base = { status: "delivered" as const, return_delivered_at: "2027-01-02T12:00:00.000Z", refund_id: null };
    expect(returnRefundDue(base)).toBe(true);
    expect(returnRefundDue({ ...base, status: "in_transit" })).toBe(false);
    expect(returnRefundDue({ ...base, return_delivered_at: null })).toBe(false);
    expect(returnRefundDue({ ...base, refund_id: "re_123" })).toBe(false);
  });
  it("routine requested and approved returns are open without being staff cases", () => {
    expect(orderReturnOpen("requested")).toBe(true);
    expect(orderReturnOpen("approved")).toBe(true);
    expect(orderReturnOpen("declined")).toBe(false);
    expect(orderReturnOpen("refunded")).toBe(false);
  });
});
