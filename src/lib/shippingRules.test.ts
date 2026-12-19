import { describe, it, expect } from "vitest";
import { classifyShipItem, quoteShipping, incrementalShippingCents, resolveShipMode, resolveCardShip, isCardCategory, envelopeEstimate, fitsLetterEnvelope, NONMACHINABLE_SURCHARGE_CENTS, shippingRuleLabel } from "./shippingRules";

const card = (valueCents: number, quantity = 1) => ({ kind: "single_card" as const, quantity, valueCents });

describe("shipping rules", () => {
  it("1–2 cards in a top loader cost the buyer $0.80", () => {
    expect(quoteShipping([card(500)]).buyerCents).toBe(80);
    const q = quoteShipping([card(500), card(400)]);
    expect(q.rule).toBe("cards_start");
    expect(q.buyerCents).toBe(80);
    expect(q.sellerAbsorbsCents).toBe(0);
  });
  it("3+ cards cost more than $0.80 and keep rising with weight", () => {
    const three = quoteShipping([card(300, 3)]).buyerCents;
    expect(three).toBeGreaterThan(80);
    expect(quoteShipping([card(100, 6)]).buyerCents).toBeGreaterThan(three);
  });
  it("seller free shipping: buyer pays nothing and the seller covers the postage", () => {
    const q = quoteShipping([{ ...card(500), cardShip: "free" as const }]);
    expect(q.rule).toBe("cards_free");
    expect(q.buyerCents).toBe(0);
    expect(q.sellerAbsorbsCents).toBe(q.postageCents);
    const tracked = quoteShipping([{ ...card(2500), cardShip: "free" as const }]);
    expect(tracked.buyerCents).toBe(0);
    expect(tracked.sellerAbsorbsCents).toBeGreaterThanOrEqual(475);
  });
  it("a free-shipping card combined with a paid card charges only for the paid card", () => {
    expect(quoteShipping([{ ...card(500), cardShip: "free" as const }, card(400)]).buyerCents).toBe(80);
  });
  it("cards worth $20+ upgrade to a tracked bubble mailer the buyer pays for", () => {
    expect(quoteShipping([card(1999)]).packaging).toBe("envelope");
    const q = quoteShipping([card(2000)]);
    expect(q.packaging).toBe("bubble");
    expect(q.tracked).toBe(true);
    expect(q.buyerCents).toBe(q.postageCents);
    expect(q.buyerCents).toBeGreaterThanOrEqual(475);
  });
  it("combined card value counts toward the $20 upgrade", () => {
    expect(quoteShipping([card(1000), card(1000), card(1000)]).packaging).toBe("bubble");
  });
  it("a seller can require a tracked mailer on a card under $20", () => {
    const q = quoteShipping([{ ...card(800), cardShip: "tracked" as const }]);
    expect(q.tracked).toBe(true);
    expect(q.buyerCents).toBe(q.postageCents);
  });
  it("combines several cards into one charge rather than per-card prices", () => {
    expect(quoteShipping([card(300), card(300), card(300), card(300)]).buyerCents).toBeLessThan(4 * 80);
  });
  it("a card sold in a top loader or sleeve is still a card; packs of supplies are accessories", () => {
    for (const title of ["Charizard VMAX (in toploader)", "Pikachu Holo with hard sleeve", "Luffy SR - ships in top loader", "Mewtwo w/ penny sleeve + top loader", "Blastoise holo, card saver included"]) {
      expect(classifyShipItem({ category: "pokemon", title })).toBe("single_card");
    }
    expect(classifyShipItem({ category: "pokemon", title: "Ultra Pro Top Loaders 25 ct" })).toBe("accessory");
    expect(classifyShipItem({ category: "pokemon", title: "100 penny sleeves" })).toBe("accessory");
    expect(resolveCardShip(undefined, "free")).toBe("free");
    expect(resolveCardShip(undefined, "carrier")).toBe("standard");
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
  it("recognises card games by display name as well as by key", () => {
    for (const c of ["pokemon", "Pokémon", "POKEMON", "One Piece", "one_piece", "Yu-Gi-Oh!", "Magic: The Gathering", "Disney Lorcana", "Sports"]) expect(isCardCategory(c)).toBe(true);
    for (const c of ["", null, "funko", "electronics", "Home & Garden"]) expect(isCardCategory(c)).toBe(false);
  });

  describe("top loaders in letter envelopes (Owner rule, Dec 19 2026)", () => {
    it("a card in a top loader is ordinary letter postage: no surcharge unless the seller says the envelope is stiff", () => {
      const plain = quoteShipping([card(500)]);
      expect(plain).toMatchObject({ packaging: "envelope", nonmachinable: false, buyerCents: 80 });
      const stiff = quoteShipping([{ ...card(500), envelopeStiff: true }]);
      expect(stiff).toMatchObject({ packaging: "envelope", nonmachinable: true, buyerCents: 80 + NONMACHINABLE_SURCHARGE_CENTS });
      expect(NONMACHINABLE_SURCHARGE_CENTS).toBe(49);
      expect(shippingRuleLabel(stiff)).toMatch(/stiff envelope/);
      expect(shippingRuleLabel(plain)).toMatch(/from \$0\.80/);
    });
    it("several top-loaded cards share one letter: priced by the ounce, the surcharge added once", () => {
      expect([1, 2, 3, 4, 5, 6].map((n) => quoteShipping([card(200, n)]).buyerCents)).toEqual([80, 80, 109, 109, 138, 138]);
      expect(quoteShipping([{ ...card(200, 3), envelopeStiff: true }, card(200, 2)]).buyerCents).toBe(138 + 49);
    });
    it("stops being a letter past 1/4 inch or 3.5 oz and ships tracked instead, without any letter surcharge", () => {
      // No fixed card count (Owner rule, Dec 19 2026 13:49 UTC): the expected weight and thickness decide.
      expect(envelopeEstimate(8).thicknessIn).toBeLessThanOrEqual(0.25);
      expect(envelopeEstimate(8).weightOz).toBeLessThanOrEqual(3.5);
      expect(envelopeEstimate(9).weightOz).toBeGreaterThan(3.5);
      expect(fitsLetterEnvelope(8)).toBe(true);
      expect(fitsLetterEnvelope(9)).toBe(false);
      expect([7, 8].map((n) => quoteShipping([card(200, n)]).buyerCents)).toEqual([138, 167]);
      const nine = quoteShipping([{ ...card(200, 9), envelopeStiff: true }]);
      expect(nine).toMatchObject({ packaging: "bubble", tracked: true, nonmachinable: false });
      expect(nine.buyerCents).toBeGreaterThanOrEqual(475);
    });
    it("a stiff flag never touches tracked mailers, $20+ orders, free shipping or non-card packages", () => {
      expect(quoteShipping([{ ...card(2500), envelopeStiff: true }]).nonmachinable).toBe(false);
      expect(quoteShipping([{ ...card(500), cardShip: "tracked" as const, envelopeStiff: true }]).nonmachinable).toBe(false);
      const free = quoteShipping([{ ...card(500), cardShip: "free" as const, envelopeStiff: true }]);
      expect(free).toMatchObject({ buyerCents: 0, postageCents: 129, sellerAbsorbsCents: 129 });
      expect(quoteShipping([{ kind: "sealed" as const, quantity: 1, valueCents: 500, envelopeStiff: true }]).nonmachinable).toBe(false);
    });
  });
});
