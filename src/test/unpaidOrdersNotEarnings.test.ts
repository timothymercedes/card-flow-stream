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

import { orderNeverCharged, orderWasPaid, sellerSalesSummary } from "@/lib/sellerOrderMoney";

describe("an order marked paid that was never charged is not a sale", () => {
  const neverCharged = { status: "cancelled", payment_status: "paid", paid_at: "2026-05-05T00:00:00Z", stripe_payment_intent_id: null, amount: 10, shipping_amount: 0 };
  it("cancelled, marked paid, no payment reference and no refund: never charged", () => {
    expect(orderNeverCharged(neverCharged)).toBe(true);
    expect(orderWasPaid(neverCharged)).toBe(false);
  });
  it("a payment reference, a charge, a refund or a standing order keeps it a paid order", () => {
    expect(orderWasPaid({ ...neverCharged, stripe_payment_intent_id: "pi_1" })).toBe(true);
    expect(orderWasPaid({ ...neverCharged, stripe_charge_id: "ch_1" })).toBe(true);
    expect(orderWasPaid({ ...neverCharged, refunded_amount: 10 })).toBe(true);
    expect(orderWasPaid({ ...neverCharged, status: "delivered" })).toBe(true);
  });
  it("a screen that did not load the payment reference changes nothing", () => {
    expect(orderWasPaid({ status: "cancelled", payment_status: "paid", paid_at: "2026-05-05T00:00:00Z" })).toBe(true);
  });
  it("gross sales leave it out and keep a genuinely refunded sale; shipping and unpaid processing are reported apart", () => {
    const s = sellerSalesSummary([
      neverCharged,
      { status: "cancelled", payment_status: "refunded", stripe_payment_intent_id: "pi_2", amount: 32.99, shipping_amount: 0.99, refunded_amount: 33.98 },
      { status: "delivered", payment_status: "paid", paid_at: "x", stripe_payment_intent_id: "pi_3", amount: 2.8, shipping_amount: 0.8, commission_amount: 0.1, seller_payout_amount: 1.9, seller_processing_fee_cents: 0, processing_fee_cents: 40 },
      { status: "delivered", payment_status: "paid", paid_at: "x", stripe_payment_intent_id: "pi_4", amount: 2.8, shipping_amount: 0.8, commission_amount: 0.16, seller_payout_amount: 1.84, seller_processing_fee_cents: 0, processing_fee_cents: 40 },
      { status: "pending", payment_status: "failed", stripe_payment_intent_id: null, amount: 2.8, shipping_amount: 0.8, commission_amount: 0.16, seller_payout_amount: 1.84 },
    ]);
    expect(s.grossPaid).toBe(36);
    expect(s.refunds).toBe(32);
    expect(s.netSales).toBe(4);
    expect(s.fees).toBe(0.26);
    expect(s.earnings).toBe(3.74);
    expect(s.shippingCollected).toBe(1.6);
    expect(s.processingNotCharged).toBe(0.8);
  });
});
