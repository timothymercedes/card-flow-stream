import { describe, expect, it } from "vitest";
import { LABEL_NOT_PAID_MESSAGE, LABEL_ORDER_CLOSED_MESSAGE, labelPurchaseProblem } from "./labelEligibility";

describe("a label is bought only for a paid order that is going ahead", () => {
  it("allows a paid order", () => expect(labelPurchaseProblem({ payment_status: "paid", status: "pending" })).toBeNull());
  it("an item barcode or hand check does not lock postage", () => expect(labelPurchaseProblem({ payment_status: "paid", status: "pending", shipment_verified_at: "2026-12-26" })).toBeNull());
  it("cannot buy postage after package verification or fulfillment", () => {
    for (const facts of [{ dropoff_scanned_at: "2026-12-26" }, { envelope_mailed_at: "2026-12-26" }, { status: "delivered" }, { first_scan_at: "2026-12-26" }]) expect(labelPurchaseProblem({ payment_status: "paid", ...facts })).toContain("authorized label reprint");
  });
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
