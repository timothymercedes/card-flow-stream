import { describe, expect, it } from "vitest";
import { marketplaceBuyerPlatformFeeCents } from "@/lib/feePolicy";
import { calculateFees } from "@/lib/stripe.server";

// Calculation checks only; full staging checkout/payment verification remains required.
describe("existing Marketplace $1.23 fee boundaries", () => {
  it("$19.99 merchandise has no platform fee", () => {
    expect(marketplaceBuyerPlatformFeeCents(1_999)).toBe(0);
  });
  it("exactly $20.00 merchandise has a $1.23 platform fee", () => {
    expect(marketplaceBuyerPlatformFeeCents(2_000)).toBe(123);
  });
  it("$50.00 merchandise still has only a $1.23 platform fee", () => {
    expect(marketplaceBuyerPlatformFeeCents(5_000)).toBe(123);
  });
  it("multiple items totaling $20 have one $1.23 platform fee", () => {
    const subtotal = [800, 700, 500].reduce((sum, item) => sum + item, 0);
    expect(marketplaceBuyerPlatformFeeCents(subtotal)).toBe(123);
  });
  it("shipping does not turn $19.99 merchandise into fee-eligible merchandise", () => {
    const merchandise = 1_999;
    const shipping = 1_000;
    expect(merchandise + shipping).toBe(2_999);
    expect(marketplaceBuyerPlatformFeeCents(merchandise)).toBe(0);
  });
  it("sales tax does not turn $19.99 merchandise into fee-eligible merchandise", () => {
    const merchandise = 1_999;
    const tax = 200;
    expect(merchandise + tax).toBe(2_199);
    expect(marketplaceBuyerPlatformFeeCents(merchandise)).toBe(0);
  });
  it("processing remains a separate charge, not a replacement for the $1.23 fee", () => {
    const fees = calculateFees(2_000, {
      platformFeeCentsOverride: marketplaceBuyerPlatformFeeCents(2_000),
      sellerAbsorbedFeeCentsOverride: 0,
      commissionCentsOverride: 100,
    });
    expect(fees.platformFee).toBe(123);
    expect(fees.buyerProcessingFee).toBe(95);
    expect(fees.buyerTotal).toBe(2_218);
    expect(fees.sellerNet).toBe(1_900);
  });
});
