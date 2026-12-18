import { describe, expect, it } from "vitest";
import { SELLER_AGREEMENT_VERSION, sellerAgreementState } from "@/lib/legal";

describe("seller agreement acceptance", () => {
  const seller = { is_seller: true, seller_status: "approved" };
  it("asks a seller who accepted an earlier version to accept the updated one", () => {
    expect(sellerAgreementState({ ...seller, seller_agreement_version: "1.0" })).toBe("update");
  });
  it("asks only once per version", () => {
    expect(sellerAgreementState({ ...seller, seller_agreement_version: SELLER_AGREEMENT_VERSION, seller_agreement_review_required: false })).toBe("accepted");
  });
  it("includes the current agreements in new seller onboarding", () => {
    expect(sellerAgreementState({ ...seller, seller_agreement_version: null })).toBe("first_time");
    expect(sellerAgreementState({ is_seller: false, seller_status: "pending", seller_agreement_version: null })).toBe("first_time");
  });
  it("asks again when staff request a review of the current version", () => {
    expect(sellerAgreementState({ ...seller, seller_agreement_version: SELLER_AGREEMENT_VERSION, seller_agreement_review_required: true })).toBe("update");
  });
  it("never asks buyers", () => {
    expect(sellerAgreementState({ is_seller: false, seller_status: null, seller_agreement_version: null })).toBe("not_seller");
    expect(sellerAgreementState(null)).toBe("not_seller");
  });
});
