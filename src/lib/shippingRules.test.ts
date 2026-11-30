import { describe, it, expect } from "vitest";
import { classifyShipItem, quoteShipping, incrementalShippingCents } from "./shippingRules";

const card = (valueCents: number, quantity = 1) => ({ kind: "single_card" as const, quantity, valueCents });

describe("shipping rules", () => {
  it("1–2 cards ship free for the buyer and the seller absorbs postage", () => {
    const q = quoteShipping([card(500), card(400)]);
    expect(q.rule).toBe("cards_free");
    expect(q.buyerCents).toBe(0);
    expect(q.sellerAbsorbsCents).toBeGreaterThan(0);
  });
  it("3+ cards start at $0.80 for the buyer", () => {
    const q = quoteShipping([card(300, 3)]);
    expect(q.rule).toBe("cards_start");
    expect(q.buyerCents).toBe(80);
  });
  it("shipping rises with combined card weight", () => {
    expect(quoteShipping([card(100, 12)]).buyerCents).toBeGreaterThan(80);
  });
  it("cards worth $20+ upgrade to a tracked bubble mailer", () => {
    expect(quoteShipping([card(1999)]).packaging).toBe("envelope");
    const q = quoteShipping([card(2000)]);
    expect(q.packaging).toBe("bubble");
    expect(q.tracked).toBe(true);
    expect(q.buyerCents).toBe(0);
  });
  it("combined card value counts toward the $20 upgrade", () => {
    const q = quoteShipping([card(1000), card(1000), card(1000)]);
    expect(q.packaging).toBe("bubble");
    expect(q.buyerCents).toBeGreaterThanOrEqual(80);
  });
  it("combines several cards into one charge rather than per-card prices", () => {
    expect(quoteShipping([card(300), card(300), card(300), card(300)]).buyerCents).toBe(80);
  });
  it("slabs, sealed product and other merchandise pay the real package cost", () => {
    expect(classifyShipItem({ category: "pokemon", title: "Charizard PSA 10" })).toBe("graded_card");
    expect(classifyShipItem({ category: "pokemon", title: "Evolving Skies Booster Box" })).toBe("sealed");
    expect(classifyShipItem({ category: "electronics", department: "electronics", title: "Headphones" })).toBe("general");
    const q = quoteShipping([{ kind: "graded_card", quantity: 1, valueCents: 500 }]);
    expect(q.rule).toBe("package");
    expect(q.buyerCents).toBeGreaterThan(0);
  });
  it("a low seller-entered price never undercuts postage", () => {
    const q = quoteShipping([{ kind: "general", quantity: 1, valueCents: 5000 }], { carrierCents: 1200, sellerFlatCents: 300 });
    expect(q.buyerCents).toBe(1200);
  });
  it("live wins pay only what they add to the combined package", () => {
    expect(incrementalShippingCents(80, 0)).toBe(80);
    expect(incrementalShippingCents(80, 80)).toBe(0);
  });
});
