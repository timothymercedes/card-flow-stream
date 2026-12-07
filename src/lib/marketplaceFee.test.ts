import { describe, expect, it } from "vitest";
import { calculateFees } from "./stripe.server";
import { marketplacePlatformFeeCents } from "./marketplaceFeeRates";

describe("Marketplace buyer platform fee is removed: no $1.23 at any order size", () => {
  it("$19.99 merchandise has no platform fee", () => expect(calculateFees(1999).platformFee).toBe(0));
  it("$20.00 merchandise has no platform fee", () => expect(calculateFees(2000).platformFee).toBe(0));
  it("$50.00 merchandise has no platform fee", () => expect(calculateFees(5000).platformFee).toBe(0));
  it("multiple items totaling $20 get no platform fee", () => {
    const subtotal = [700, 800, 500].reduce((a, b) => a + b, 0);
    expect(calculateFees(subtotal).platformFee).toBe(0);
  });
  it("shipping and tax never lift $19.99 merchandise over the threshold", () => {
    expect(marketplacePlatformFeeCents(1999)).toBe(0);
    expect(calculateFees(1999).buyerTotal).toBeLessThan(1999 + 123 + 100);
  });
  it("processing fee stays separate from the platform fee", () => {
    const f = calculateFees(2000);
    expect(f.buyerProcessingFee).toBeGreaterThan(0);
    expect(f.buyerTotal).toBe(2000 + f.buyerProcessingFee);
    const g = calculateFees(1999);
    expect(g.buyerTotal).toBe(1999 + g.buyerProcessingFee);
  });
  it("seller never absorbs a waived fee under $20", () => expect(calculateFees(1999).sellerAbsorbedFee).toBe(0));
});

describe("Marketplace buyer processing fee (2.9% + $0.30, grossed up on the full charge)", () => {
  const recovers = (chargeCents: number, feeCents: number) =>
    expect(feeCents).toBeGreaterThanOrEqual(Math.round(chargeCents * 0.029 + 30));
  it("$19.99 merchandise, no shipping or tax", () => {
    const f = calculateFees(1999);
    expect([f.platformFee, f.buyerProcessingFee, f.buyerTotal]).toEqual([0, 91, 2090]);
    recovers(f.buyerTotal, f.buyerProcessingFee);
  });
  it("$20 merchandise: no platform fee, processing on the items only", () => {
    const f = calculateFees(2000);
    expect([f.platformFee, f.buyerProcessingFee, f.buyerTotal]).toEqual([0, 91, 2091]);
    recovers(f.buyerTotal, f.buyerProcessingFee);
  });
  it("$50 merchandise", () => {
    const f = calculateFees(5000);
    expect([f.platformFee, f.buyerProcessingFee, f.buyerTotal]).toEqual([0, 181, 5181]);
  });
  it("multiple items totaling $20 get no platform fee and one processing fee", () => {
    const f = calculateFees(700 + 800 + 500);
    expect([f.platformFee, f.buyerProcessingFee]).toEqual([0, 91]);
  });
  it("$19.99 + $5 shipping + $1.60 tax: $0 platform fee, processing on $26.59", () => {
    const f = calculateFees(1999, { extraChargeCents: 500 + 160 });
    expect(f.platformFee).toBe(0);
    expect(f.processingBaseCents).toBe(2659);
    expect(f.buyerProcessingFee).toBe(111);
    const charge = f.buyerTotal + 500 + 160;
    expect(charge).toBe(2770);
    recovers(charge, f.buyerProcessingFee);
    expect(f.processingFee).toBe(Math.round(charge * 0.029 + 30));
  });
  it("live split mode is unchanged when no extras are passed", () => {
    const f = calculateFees(2000, { feeSplitMode: "split", platformFeeCentsOverride: 0 });
    expect(f.processingBaseCents).toBe(2000);
  });
});
