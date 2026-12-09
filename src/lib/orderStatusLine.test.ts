import { describe, expect, it } from "vitest";
import { orderStatusLine } from "./orderStatusLine";

describe("one status per order", () => {
  it("shows a cancelled order as cancelled even when its payment record still says paid", () => {
    expect(orderStatusLine({ status: "cancelled", payment_status: "paid" }).label).toBe("Cancelled");
  });
  it("shows a refund as refunded, not as cancelled and refunded", () => {
    expect(orderStatusLine({ status: "cancelled", payment_status: "refunded" }).label).toBe("Refunded");
  });
  it("shows a failed payment instead of pending", () => {
    expect(orderStatusLine({ status: "pending", payment_status: "failed" }).label).toBe("Payment failed");
  });
  it("keeps unpaid orders out of shipping", () => {
    expect(orderStatusLine({ status: "pending", payment_status: "awaiting_payment" }, "seller").label).toBe("Awaiting payment");
    expect(orderStatusLine({ status: "pending", payment_status: "paid" }, "seller").label).toBe("Paid — needs shipping");
    expect(orderStatusLine({ status: "pending", payment_status: "paid" }).label).toBe("Paid — preparing to ship");
  });
  it("follows shipping once paid", () => {
    expect(orderStatusLine({ status: "shipped", payment_status: "paid" }).label).toBe("Shipped");
    expect(orderStatusLine({ status: "delivered", payment_status: "paid" }).label).toBe("Delivered");
  });
});
