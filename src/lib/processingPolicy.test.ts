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
  it("Live before release keeps the earlier rule: 2% capped at $5 and buyer processing for payments 1 to 5", () => {
    expect(liveFeeRules(1, 10_000, { released: false, legacy })).toMatchObject({ platformFeeCents: 200, mode: "buyer" });
    expect(liveFeeRules(6, 10_000, { released: false, legacy })).toMatchObject({ platformFeeCents: 0, mode: "seller_absorbed" });
  });
  it("Live after release: no platform fee on any payment, buyer pays processing on every payment where allowed", () => {
    const card = { funding: "credit", buyerCountry: "US", buyerState: "NY" };
    for (const i of [1, 3, 5, 6, 20]) expect(liveFeeRules(i, 50_000, { released: true, card, legacy })).toMatchObject({ platformFeeCents: 0, mode: "buyer" });
  });
  it("Live after release: the seller pays where a buyer fee is not allowed", () => {
    expect(liveFeeRules(1, 5_000, { released: true, card: { funding: "debit", buyerCountry: "US", buyerState: "NY" }, legacy }).mode).toBe("seller_absorbed");
    expect(liveFeeRules(1, 5_000, { released: true, card: { funding: "credit", buyerCountry: "CA" }, legacy }).mode).toBe("seller_absorbed");
    expect(liveFeeRules(1, 5_000, { released: true, card: { funding: "credit", buyerCountry: "US", buyerState: "MA" }, legacy }).mode).toBe("seller_absorbed");
    expect(liveFeeRules(1, 5_000, { released: true, legacy }).mode).toBe("seller_absorbed");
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
