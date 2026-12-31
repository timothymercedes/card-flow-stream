import { describe, expect, it } from "vitest";
import { chargedRateBps, estimateOfferProceeds, LOWER_COSTS_MESSAGE } from "@/lib/sellerProceeds";

describe("estimated proceeds before accepting or countering an offer", () => {
  it("uses the seller's recorded rate on the item price only", () => {
    // The isolated run: $4.50 at 8% -> 36 cents commission; $14.00 at 8% -> $1.12.
    expect(estimateOfferProceeds({ priceCents: 450, rateBps: 800, sellerPaysProcessing: false })).toMatchObject({ sellingFeeCents: 36, processingOnItemCents: null, estimatedNetCents: 414 });
    expect(estimateOfferProceeds({ priceCents: 1400, rateBps: 800, sellerPaysProcessing: false })?.sellingFeeCents).toBe(112);
    expect(estimateOfferProceeds({ priceCents: 10000, rateBps: 300, sellerPaysProcessing: false })).toMatchObject({ sellingFeeCents: 300, estimatedNetCents: 9700 });
  });
  it("adds card processing on the item price only when the seller pays it", () => {
    expect(estimateOfferProceeds({ priceCents: 10000, rateBps: 800, sellerPaysProcessing: true })).toMatchObject({ sellingFeeCents: 800, processingOnItemCents: 320, estimatedNetCents: 8880 });
  });
  it("never shows a negative amount and gives nothing for a price or rate it cannot read", () => {
    expect(estimateOfferProceeds({ priceCents: 20, rateBps: 800, sellerPaysProcessing: true })?.estimatedNetCents).toBe(0);
    for (const bad of [0, -5, Number.NaN]) expect(estimateOfferProceeds({ priceCents: bad, rateBps: 800, sellerPaysProcessing: false })).toBeNull();
    expect(estimateOfferProceeds({ priceCents: 500, rateBps: Number.NaN, sellerPaysProcessing: false })).toBeNull();
  });
  it("charges the lower of the tier rate and an open new-seller promotion, and nothing is guessed before tiers are in force", () => {
    expect(chargedRateBps({ tiersActive: true, current: { rateBps: 800 }, promo: null })).toBe(800);
    expect(chargedRateBps({ tiersActive: true, current: { rateBps: 800 }, promo: { status: "active", rateBps: 500 } })).toBe(500);
    expect(chargedRateBps({ tiersActive: true, current: { rateBps: 400 }, promo: { status: "active", rateBps: 500 } })).toBe(400);
    expect(chargedRateBps({ tiersActive: true, current: { rateBps: 800 }, promo: { status: "expired", rateBps: 500 } })).toBe(800);
    expect(chargedRateBps({ tiersActive: false, current: { rateBps: 800 } })).toBeNull();
  });
  it("keeps the Owner's wording exactly", () => {
    expect(LOWER_COSTS_MESSAGE).toBe("Lower selling costs can give you more flexibility to negotiate with buyers, make competitive offers and grow your business.");
  });
});
