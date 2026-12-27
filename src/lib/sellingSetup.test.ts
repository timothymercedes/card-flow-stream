import { describe, expect, it } from "vitest";
import { opensSelling, sellerAgreementCurrent } from "./sellingSetup";
import { SELLER_AGREEMENT_VERSION } from "./legal";

describe("My Vault: store setup is asked only when selling, offers or trading is switched on", () => {
  it("does not ask for an item that is only kept in the collection", () => {
    expect(opensSelling(null, {})).toBe(false);
    expect(opensSelling({}, { accept_trades: false, trade_plus_cash: false, accept_offers: false })).toBe(false);
  });
  it.each(["accept_trades", "trade_plus_cash", "accept_offers"] as const)("asks when %s is switched on", (key) => {
    expect(opensSelling({ [key]: false }, { [key]: true })).toBe(true);
    expect(opensSelling(null, { [key]: true })).toBe(true);
  });
  it("does not ask again for a setting that was already on, or when one is switched off", () => {
    expect(opensSelling({ accept_offers: true }, { accept_offers: true })).toBe(false);
    expect(opensSelling({ accept_offers: true, accept_trades: true }, { accept_offers: false, accept_trades: true })).toBe(false);
  });
});

describe("Seller Agreement on record", () => {
  it("is not on record for a collector who never accepted", () => {
    expect(sellerAgreementCurrent(null)).toBe(false);
    expect(sellerAgreementCurrent({ seller_agreement_version: null })).toBe(false);
  });
  it("must be accepted again after an update or when a review is required", () => {
    expect(sellerAgreementCurrent({ seller_agreement_version: "1.0" })).toBe(false);
    expect(sellerAgreementCurrent({ seller_agreement_version: SELLER_AGREEMENT_VERSION, seller_agreement_review_required: true })).toBe(false);
  });
  it("is on record once the current version is accepted", () => {
    expect(sellerAgreementCurrent({ seller_agreement_version: SELLER_AGREEMENT_VERSION })).toBe(true);
  });
});
