import { describe, expect, it } from "vitest";
import { orderIsRealizedSale } from "@/lib/sellerOrderMoney";
import { bothControlledTesters } from "@/lib/paymentConfirmation";

describe("unpaid orders are never sales or earnings", () => {
  it("an order waiting for payment counts for nothing", () => {
    expect(orderIsRealizedSale({ status: "pending", payment_status: "awaiting_payment" })).toBe(false);
    expect(orderIsRealizedSale({ status: "pending", payment_status: "processing" })).toBe(false);
    expect(orderIsRealizedSale({ status: "pending", payment_status: "failed" })).toBe(false);
    expect(orderIsRealizedSale({ status: "pending", payment_status: null })).toBe(false);
  });
  it("a paid order counts, whether or not it has been delivered", () => {
    expect(orderIsRealizedSale({ status: "pending", payment_status: "paid" })).toBe(true);
    expect(orderIsRealizedSale({ status: "delivered", payment_status: "paid" })).toBe(true);
  });
  it("cancelled and refunded orders do not count", () => {
    expect(orderIsRealizedSale({ status: "cancelled", payment_status: "paid" })).toBe(false);
    expect(orderIsRealizedSale({ status: "pending", payment_status: "refunded" })).toBe(false);
  });
});

describe("who is told that production testing is switched off", () => {
  const a = "1842c2fb-fbc4-4be1-8030-d381e446cb3a", b = "cebe3c3a-e2ec-4e1f-810d-da8b011da8f6", c = "a1037992-1386-4279-a025-54eda1610e44";
  it("only two different approved test accounts", () => {
    expect(bothControlledTesters(`${a},${b}`, { buyerId: a, sellerId: b })).toBe(true);
    expect(bothControlledTesters(`${a},${b}`, { buyerId: c, sellerId: b })).toBe(false);
    expect(bothControlledTesters(`${a},${b}`, { buyerId: a, sellerId: a })).toBe(false);
    expect(bothControlledTesters("", { buyerId: a, sellerId: b })).toBe(false);
  });
});
