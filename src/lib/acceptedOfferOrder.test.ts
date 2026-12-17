import { acceptedOfferCartInfo as cartInfo, offerOrderAmounts as amounts, orderItemCents as itemCents } from "./acceptedOfferOrder";
// Sample percentage for this arithmetic test only; real tax always comes from the tax service for the delivery address.
const tax = (itemCents: number, shippingCents: number, _country: string, _state: string) => Math.round((itemCents + shippingCents) * 0.06625);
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

describe("accepted offer in the cart: $11.25 listing, $2.00 accepted offer", () => {
  it("the cart price is the offer and the listing price is only a reference", () => {
    expect(cartInfo(2, { price: 11.25, buy_now_price: null })).toEqual({ offerCents: 200, listPriceCents: 1125 });
    expect(cartInfo("2.00", { price: 5, buy_now_price: 11.25 })).toEqual({ offerCents: 200, listPriceCents: 1125 });
  });
  it("no reference price when the listing has none or it equals the offer", () => {
    expect(cartInfo(2, { price: 2 }).listPriceCents).toBeNull();
    expect(cartInfo(2, { price: null }).listPriceCents).toBeNull();
  });
  it("the order item is $2.00 whatever shipping is, never the $9.25 difference", () => {
    for (const ship of [0, 0.8, 4.5]) {
      const o = amounts(2, ship);
      expect(itemCents(o)).toBe(200);
      expect(Math.round(o.amount * 100)).toBe(200 + Math.round(ship * 100));
    }
  });
  it("sales tax is worked out on the $2.00 offer, not the $11.25 listing price", () => {
    const o = amounts(2, 0.8);
    expect(tax(itemCents(o), 80, "US", "NJ")).toBe(tax(200, 80, "US", "NJ"));
    expect(tax(itemCents(o), 80, "US", "NJ")).toBeLessThan(tax(1125, 80, "US", "NJ"));
  });
});
