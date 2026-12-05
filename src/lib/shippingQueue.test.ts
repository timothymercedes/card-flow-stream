import { describe, expect, it } from "vitest";
import { isPackableOrder } from "./shippingQueue";

describe("seller packing queue", () => {
  it("lists a paid, open order", () => {
    expect(isPackableOrder({ payment_status: "paid", status: "pending", prep_status: "label_pending" })).toBe(true);
  });
  it("never lists unpaid, failed, refunded or cancelled orders", () => {
    expect(isPackableOrder({ payment_status: "awaiting_payment", status: "pending", prep_status: "label_pending" })).toBe(false);
    expect(isPackableOrder({ payment_status: "failed", status: "pending", prep_status: "label_pending" })).toBe(false);
    expect(isPackableOrder({ payment_status: "refunded", status: "cancelled", prep_status: "label_pending" })).toBe(false);
    expect(isPackableOrder({ payment_status: "paid", status: "cancelled", prep_status: "ready_for_dropoff" })).toBe(false);
  });
  it("drops delivered orders", () => {
    expect(isPackableOrder({ payment_status: "paid", status: "delivered", prep_status: "delivered" })).toBe(false);
  });
});
