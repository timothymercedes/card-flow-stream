import { describe, it, expect } from "vitest";
import { calculateFees } from "./stripe.server";
import { classifyShipItem, quoteShipping } from "./shippingRules";
import { marketplaceBuyerPlatformFeeCents } from "./feePolicy";
import { offerOrderAmounts, orderItemCents } from "./acceptedOfferOrder";
import { chargeTotalCents, itemizedCharge } from "./checkoutBreakdown";

// Sample tax percentages for this arithmetic test only; real tax always comes from the tax service for the delivery address.
const SAMPLE_RATE: Record<string, number> = { NY: 0.04, NJ: 0.06625, OR: 0 };
const calculateOrderTaxCents = (itemCents: number, shippingCents: number, _country: string, state: string) => Math.round((itemCents + shippingCents) * (SAMPLE_RATE[state] ?? 0));

/** The whole buyer charge for one accepted Marketplace offer, built from the same rules the checkout uses. */
function offerCharge(offerUsd: number, listing: { category: string; department: string | null; title: string }, state: string) {
  const kind = classifyShipItem(listing);
  const shippingCents = quoteShipping([{ kind, quantity: 1, valueCents: Math.round(offerUsd * 100), mode: "carrier", flatCents: 0, cardShip: "standard" }]).buyerCents;
  const order = offerOrderAmounts(offerUsd, shippingCents / 100);
  const itemsCents = orderItemCents(order);
  const taxCents = calculateOrderTaxCents(itemsCents, shippingCents, "US", state);
  const platformFeeCents = marketplaceBuyerPlatformFeeCents(itemsCents);
  const fees = calculateFees(itemsCents, { commissionCentsOverride: Math.round(itemsCents * 0.05), platformFeeCentsOverride: platformFeeCents, sellerAbsorbedFeeCentsOverride: 0, extraChargeCents: shippingCents + taxCents });
  const total = fees.buyerTotal + shippingCents + taxCents;
  const lines = itemizedCharge({ itemsCents, shippingCents, taxCents, insuranceCents: 0, platformFeeCents: fees.platformFee, intlFeeCents: fees.intlFee, processingFeeCents: fees.buyerProcessingFee }, total);
  return { itemsCents, shippingCents, taxCents, platformFeeCents: fees.platformFee, processingCents: fees.buyerProcessingFee, total, lines };
}

describe("accepted offer: what the buyer is charged", () => {
  const dugtrio = { category: "Pokémon", department: "collectibles", title: "Dark Dugtrio" };

  it("a $2.00 offer on a single card is $2.00 + $0.80 shipping + processing: $3.20 where no sales tax applies", () => {
    const c = offerCharge(2, dugtrio, "OR");
    expect(c).toMatchObject({ itemsCents: 200, shippingCents: 80, taxCents: 0, platformFeeCents: 0, processingCents: 40, total: 320 });
    expect(c.lines.map((l) => `${l.label} ${l.cents}`)).toEqual(["Items 200", "Shipping 80", "Card processing fee 40"]);
  });
  it("never $11.25: the card is not priced as a one-pound package", () => {
    expect(offerCharge(2, dugtrio, "OR").total).toBeLessThan(400);
    expect(offerCharge(2, { ...dugtrio, category: "pokemon" }, "OR").total).toBe(offerCharge(2, dugtrio, "OR").total);
  });
  it("no Marketplace platform fee at any offer size, and the lines always add up to the charge", () => {
    for (const offer of [2, 19.99, 20, 85, 500]) {
      for (const state of ["OR", "NY", "CA", "NJ"]) {
        const c = offerCharge(offer, dugtrio, state);
        expect(c.platformFeeCents).toBe(0);
        expect(c.itemsCents).toBe(Math.round(offer * 100));
        expect(chargeTotalCents(c.lines)).toBe(c.total);
        expect(c.lines.some((l) => l.key === "platform_fee")).toBe(false);
      }
    }
  });
  it("sales tax is added on items plus shipping where the buyer's state charges it", () => {
    expect(offerCharge(2, dugtrio, "NY")).toMatchObject({ taxCents: 11, processingCents: 40, total: 331 });
    expect(offerCharge(2, dugtrio, "NJ")).toMatchObject({ taxCents: 19, processingCents: 40, total: 339 });
    expect(offerCharge(20, dugtrio, "OR")).toMatchObject({ itemsCents: 2000, shippingCents: 475, processingCents: 105, total: 2580 });
    expect(offerCharge(85, dugtrio, "NY")).toMatchObject({ itemsCents: 8500, shippingCents: 475, taxCents: 359, processingCents: 310, total: 9644 });
  });
});
