import { describe, expect, it } from "vitest";
import { LABEL_NOT_PAID_MESSAGE, LABEL_ORDER_CLOSED_MESSAGE, labelPurchaseProblem } from "./labelEligibility";

describe("a label is bought only for a paid order that is going ahead", () => {
  it("allows a paid order", () => expect(labelPurchaseProblem({ payment_status: "paid", status: "pending" })).toBeNull());
  it("refuses every unpaid state", () => {
    for (const p of [null, undefined, "", "pending", "awaiting_payment", "processing", "failed", "requires_action"])
      expect(labelPurchaseProblem({ payment_status: p, status: "pending" })).toBe(LABEL_NOT_PAID_MESSAGE);
  });
  it("refuses cancelled and refunded orders even when they were paid", () => {
    expect(labelPurchaseProblem({ payment_status: "paid", status: "cancelled" })).toBe(LABEL_ORDER_CLOSED_MESSAGE);
    expect(labelPurchaseProblem({ payment_status: "paid", status: "refunded" })).toBe(LABEL_ORDER_CLOSED_MESSAGE);
    expect(labelPurchaseProblem({ payment_status: "refunded", status: "pending" })).toBe(LABEL_ORDER_CLOSED_MESSAGE);
  });
  it("lets a giveaway host ship a prize, which has no buyer payment, unless it was cancelled", () => {
    expect(labelPurchaseProblem({ payment_status: "pending", status: "pending", is_giveaway: true })).toBeNull();
    expect(labelPurchaseProblem({ payment_status: "pending", status: "cancelled", is_giveaway: true })).toBe(LABEL_ORDER_CLOSED_MESSAGE);
  });
});
