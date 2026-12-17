import { describe, expect, it } from "vitest";
import { buyerMayPayProcessing, cappedBuyerProcessingCents, liveFeeRules, marketplaceProcessingMode, reconcileProcessingFee } from "./processingPolicy";
import { livePlatformFeeCents, liveProcessingMode } from "./feePolicy";

const legacy = { platformFeeCents: livePlatformFeeCents, mode: liveProcessingMode };

describe("who pays card processing", () => {
  it("Marketplace and Vault: seller pays in test payments, and in real payments only once released", () => {
    expect(marketplaceProcessingMode("sandbox", undefined)).toBe("seller_absorbed");
    expect(marketplaceProcessingMode("live", undefined)).toBe("buyer");
    expect(marketplaceProcessingMode("live", "TRUE")).toBe("buyer");
    expect(marketplaceProcessingMode("live", "true")).toBe("seller_absorbed");
  });
  it("Live before release: no buyer platform fee, buyer processing for payments 1 to 3 and seller from the 4th", () => {
    expect(liveFeeRules(1, 10_000, { released: false, legacy })).toMatchObject({ platformFeeCents: 0, mode: "buyer" });
    expect(liveFeeRules(3, 10_000, { released: false, legacy })).toMatchObject({ platformFeeCents: 0, mode: "buyer" });
    expect(liveFeeRules(4, 10_000, { released: false, legacy })).toMatchObject({ platformFeeCents: 0, mode: "seller_absorbed" });
  });
  it("Live Smart Checkout: no platform fee and no payment counter; a permitted credit card pays a capped processing line on every win", () => {
    const card = { funding: "credit", buyerCountry: "US", buyerState: "NY" };
    for (const i of [1, 2, 3, 4, 6, 20]) expect(liveFeeRules(i, 50_000, { released: true, card, legacy })).toMatchObject({ platformFeeCents: 0, mode: "buyer", buyerProcessingCapRate: 0.03 });
  });
  it("Live Smart Checkout: the seller pays processing where a buyer may not be asked (debit, prepaid, unknown, outside the US, listed states)", () => {
    for (const card of [{ funding: "debit", buyerCountry: "US", buyerState: "NY" }, { funding: "prepaid", buyerCountry: "US", buyerState: "NY" }, { funding: "credit", buyerCountry: "CA" }, { funding: "credit", buyerCountry: "US", buyerState: "MA" }, {}])
      for (const i of [1, 4]) expect(liveFeeRules(i, 5_000, { released: true, card, legacy })).toEqual(expect.objectContaining({ platformFeeCents: 0, mode: "seller_absorbed" }));
    expect(liveFeeRules(1, 5_000, { released: true, legacy })).toMatchObject({ mode: "seller_absorbed" });
    expect(buyerMayPayProcessing({ funding: "prepaid", buyerCountry: "US" }).reason).toBe("not_credit");
  });
  it("caps what a buyer can be asked to pay and never goes negative", () => {
    expect(cappedBuyerProcessingCents(40, 280)).toBe(8);
    expect(cappedBuyerProcessingCents(320, 10_000)).toBe(300);
    expect(cappedBuyerProcessingCents(100, 10_000)).toBe(100);
    expect(cappedBuyerProcessingCents(-5, 10_000)).toBe(0);
  });
  it("reconciles the estimate against Stripe's real fee and never keeps a buyer excess", () => {
    expect(reconcileProcessingFee({ estimatedCents: 320, actualCents: 320, buyerPaidCents: 320 })).toEqual({ differenceCents: 0, buyerExcessCents: 0, sellerAdjustmentCents: 0 });
    expect(reconcileProcessingFee({ estimatedCents: 320, actualCents: 300, buyerPaidCents: 320 })).toMatchObject({ differenceCents: -20, buyerExcessCents: 20 });
    expect(reconcileProcessingFee({ estimatedCents: 320, actualCents: 350, buyerPaidCents: 0 })).toEqual({ differenceCents: 30, buyerExcessCents: 0, sellerAdjustmentCents: 30 });
  });
});
