import { describe, it, expect } from "vitest";
import { offerOrderAmounts, orderItemCents, validateAcceptedOffer } from "./acceptedOfferOrder";
import { classifyShipItem, quoteShipping } from "./shippingRules";
const base = {
  offer: { buyer_id: "b", status: "accepted", amount: "40", listing_id: "l" },
  listing: { id: "l", seller_id: "s", channel: "marketplace", closed_by: "offer", closed_winner_id: "b", shipping_price: 5 },
  callerId: "b",
};
describe("accepted offer order", () => {
  it("charges the offer price plus listing shipping", () => expect(validateAcceptedOffer(base)).toEqual({ ok: true, amount: 40, shipping: 5 }));
  it("refuses other users", () => expect(validateAcceptedOffer({ ...base, callerId: "x" }).ok).toBe(false));
  it("refuses unaccepted offers", () => expect(validateAcceptedOffer({ ...base, offer: { ...base.offer, status: "pending" } }).ok).toBe(false));
  it("excludes PB Store and Bazaar", () => {
    expect(validateAcceptedOffer({ ...base, listing: { ...base.listing, channel: "pb_store" } }).ok).toBe(false);
    expect(validateAcceptedOffer({ ...base, listing: { ...base.listing, channel: "bazaar" } }).ok).toBe(false);
  });
  it("the item part of the order is exactly the accepted offer and shipping is added once", () => {
    const row = offerOrderAmounts(2, 0.8);
    expect(row).toEqual({ amount: 2.8, shipping_amount: 0.8 });
    expect(orderItemCents(row)).toBe(200);
    expect(orderItemCents(offerOrderAmounts(2, 0))).toBe(200);
  });
  it("a $2.00 Pokémon card offer ships as a card ($0.80), not as a one-pound package", () => {
    // The listing that showed $11.25 stored its category as the display name "Pokémon".
    const kind = classifyShipItem({ category: "Pokémon", department: "collectibles", title: "Dark Dugtrio" });
    expect(kind).toBe("single_card");
    const q = quoteShipping([{ kind, quantity: 1, valueCents: 200, mode: "carrier", flatCents: 0, cardShip: "standard" }]);
    expect(q.buyerCents).toBe(80);
    expect(200 + q.buyerCents).toBe(280);
  });
});
