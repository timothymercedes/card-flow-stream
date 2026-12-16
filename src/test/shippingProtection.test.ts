import { describe, it, expect } from "vitest";
import { packageProtection, shippoExtra, labelRefundable, transactionRateDetails } from "@/lib/shippingProtection";

describe("package protection", () => {
  it("no insurance or signature under $100", () => {
    expect(packageProtection(9_999)).toEqual({ insureCents: 0, signature: false, required: false });
  });
  it("$100+ requires insurance for full value and signature by default", () => {
    expect(packageProtection(10_000)).toEqual({ insureCents: 10_000, signature: true, required: true });
  });
  it("buyer can waive signature only if seller allows", () => {
    expect(packageProtection(25_000, { buyerWaivedSignature: true }).signature).toBe(true);
    expect(packageProtection(25_000, { buyerWaivedSignature: true, sellerAllowsWaiver: true }).signature).toBe(false);
    expect(packageProtection(25_000, { buyerWaivedSignature: true, sellerAllowsWaiver: true }).insureCents).toBe(25_000);
  });
  it("shippo extra carries insurance and signature", () => {
    expect(shippoExtra(packageProtection(15_000), "Card")).toEqual({
      insurance: { amount: "150.00", currency: "USD", content: "Card" }, signature_confirmation: "STANDARD" });
    expect(shippoExtra(packageProtection(500), "Card")).toBeUndefined();
  });
  it("keeps verified carrier, service and cost when a transaction returns only the rate ID", () => {
    const quoted = { object_id: "rate-ups", provider: "UPS", servicelevel: { name: "Ground Saver" }, amount: "6.64" };
    expect(transactionRateDetails("rate-ups", quoted)).toBe(quoted);
    expect(transactionRateDetails(quoted, null)).toBe(quoted);
  });
  it("labels refundable only before the first scan", () => {
    expect(labelRefundable({ label_transaction_id: "t", shipping_status: "label_created" })).toBe(true);
    expect(labelRefundable({ label_transaction_id: "t", shipping_status: "in_transit" })).toBe(false);
    expect(labelRefundable({ label_transaction_id: "t", shipping_status: "label_created", label_refund_status: "QUEUED" })).toBe(false);
  });
});
