import { describe, expect, it } from "vitest";
import { upgradedBuyerShippingCents, verifyDeliveryChoice, type DeliveryQuote } from "./buyerDelivery";
const buyerId = "00000000-0000-4000-8000-000000000001";
const sellerId = "00000000-0000-4000-8000-000000000002";
const orderIds = ["00000000-0000-4000-8000-000000000003"];
const input = { buyerId, sellerId, orderIds, fingerprint: "original", nowMs: 100, optionId: "tracked" };
const quote: DeliveryQuote = { buyerId, sellerId, orderIds, fingerprint: "original", expiresAt: 101,
  options: [{ id: "tracked", label: "Tracked", buyerCents: 475, postageCents: 475, days: 3, tracked: true, carrier: "USPS", service: "Priority" }] };
describe("buyer delivery rules", () => {
  it("charges the real tracked rate when upgrading an 80-cent card shipment", () => expect(upgradedBuyerShippingCents(80,80,475)).toBe(475));
  it("keeps seller free standard shipping at zero", () => expect(upgradedBuyerShippingCents(0,475,475)).toBe(0));
  it("charges only the faster-service difference on seller-free shipping", () => expect(upgradedBuyerShippingCents(0,475,825)).toBe(350));
  it("never downgrades below seller-required base shipping", () => expect(upgradedBuyerShippingCents(475,475,350)).toBe(475));
  it("rejects fractional-cent amounts", () => expect(() => upgradedBuyerShippingCents(80,80,475.5)).toThrow());
  it("accepts only the server-priced selected option", () => expect(verifyDeliveryChoice(quote,input).buyerCents).toBe(475));
  it("rejects another buyer", () => expect(() => verifyDeliveryChoice(quote,{...input,buyerId:sellerId})).toThrow());
  it("rejects a changed cart", () => expect(() => verifyDeliveryChoice(quote,{...input,orderIds:[]})).toThrow());
  it("rejects changed pricing or destination", () => expect(() => verifyDeliveryChoice(quote,{...input,fingerprint:"changed"})).toThrow());
  it("rejects expiry at the exact boundary", () => expect(() => verifyDeliveryChoice(quote,{...input,nowMs:101})).toThrow());
  it("rejects an invented option", () => expect(() => verifyDeliveryChoice(quote,{...input,optionId:"envelope"})).toThrow());
});
