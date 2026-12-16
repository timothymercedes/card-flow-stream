import { describe, expect, it } from "vitest";
import { PROMO_BLOCKER_TEXT, promoBlockerMessage } from "./introPromotion";

describe("launch promotion eligibility messages", () => {
  it("names every reason the database can give", () => {
    for (const code of ["no_account", "seller_not_approved", "identity_not_verified", "payout_not_ready", "has_prior_sales"]) {
      expect(PROMO_BLOCKER_TEXT[code]).toBeTruthy();
    }
  });
  it("lists all reasons in one sentence", () => {
    expect(promoBlockerMessage(["identity_not_verified", "has_prior_sales"])).toBe(
      "This seller can't get the promotion: identity is not verified yet; already has a successful sale, so is not a new seller.",
    );
  });
  it("still refuses clearly when no reason is given", () => {
    expect(promoBlockerMessage(undefined)).toBe("This seller doesn't qualify for the promotion.");
  });
});
