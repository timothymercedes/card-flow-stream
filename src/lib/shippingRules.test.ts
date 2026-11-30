import { describe, it, expect } from "vitest";
import { classifyShipItem, quoteShipping, incrementalShippingCents, resolveShipMode } from "./shippingRules";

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

  const shirt = { kind: "general" as const, quantity: 1, valueCents: 2000, parcel: { weightOz: 8, lengthIn: 10, widthIn: 8, heightIn: 1 } };
  it("seller can offer free shipping and the shortfall is shown as theirs", () => {
    const q = quoteShipping([{ ...shirt, mode: "free" }], { carrierCents: 900 });
    expect(q.buyerCents).toBe(0);
    expect(q.sellerAbsorbsCents).toBe(900);
  });
  it("seller can charge less or more than the recommendation", () => {
    expect(quoteShipping([{ ...shirt, mode: "flat", flatCents: 400 }], { carrierCents: 900 }).sellerAbsorbsCents).toBe(500);
    expect(quoteShipping([{ ...shirt, mode: "flat", flatCents: 1200 }], { carrierCents: 900 }).buyerCents).toBe(1200);
  });
  it("shirt, shoes and two accessories from one seller pay one charge", () => {
    const shoes = { kind: "general" as const, quantity: 1, valueCents: 6000, parcel: { weightOz: 40, lengthIn: 13, widthIn: 8, heightIn: 5 } };
    const acc = { kind: "general" as const, quantity: 2, valueCents: 1000, parcel: { weightOz: 3, lengthIn: 6, widthIn: 4, heightIn: 1 } };
    const q = quoteShipping([{ ...shirt, mode: "carrier" }, { ...shoes, mode: "carrier" }, { ...acc, mode: "carrier" }]);
    expect(q.packages).toBe(1);
    expect(q.buyerCents).toBe(q.postageCents);
  });
  it("oversized orders split into several packages", () => {
    const heavy = { kind: "general" as const, quantity: 3, valueCents: 9000, parcel: { weightOz: 600, lengthIn: 20, widthIn: 15, heightIn: 10 } };
    expect(quoteShipping([{ ...heavy, mode: "carrier" }]).packages).toBeGreaterThan(1);
  });
  it("older listings: a typed price means the seller's own price", () => {
    expect(resolveShipMode(undefined, 500)).toBe("flat");
    expect(resolveShipMode(undefined, 0)).toBe("carrier");
  });
});
