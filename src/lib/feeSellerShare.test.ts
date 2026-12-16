import { describe, expect, it } from "vitest";
import { calculateFees } from "./stripe.server";

describe("what the seller is sent equals their recorded earnings", () => {
  it("for every item price and every way of splitting the processing fee, buyer total minus the amount kept is exactly the seller's earnings", () => {
    for (const mode of ["buyer", "split", "seller_absorbed"] as const) {
      for (let cents = 100; cents <= 30000; cents += 37) {
        const f = calculateFees(cents, { feeSplitMode: mode, platformFeeCentsOverride: Math.min(500, Math.round(cents * 0.02)) });
        expect(f.buyerTotal - f.applicationFee, `${mode} ${cents}`).toBe(f.sellerNet);
      }
    }
  });
  it("the $8.00 live win that sent the seller $7.61 for $7.60 of earnings now sends $7.60", () => {
    const f = calculateFees(800, { feeSplitMode: "buyer", platformFeeCentsOverride: 16, commissionCentsOverride: 40 });
    expect(f.sellerNet).toBe(760);
    expect(f.buyerTotal - f.applicationFee).toBe(760);
  });
});

// Owner rule Dec 12 2026: live-show processing is worked out on the whole charge, fixed fee once.
import { describe as d2, it as it2, expect as ex2 } from "vitest";
import { calculateFees as cf } from "./stripe.server";
d2("live processing covers the whole charge", () => {
  const actual = (total: number) => Math.round(total * 0.029 + 30);
  it2("buyer-paid: the processing line covers the processor's fee on item, shipping, tax and the fee itself", () => {
    for (const [item, ship, tax] of [[500, 0, 0], [900, 0, 37], [2500, 500, 240], [20000, 700, 1656], [123457, 2000, 9999]]) {
      const f = cf(item, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 0, feeSplitMode: "buyer", extraChargeCents: ship + tax });
      const total = f.buyerTotal + ship + tax;
      ex2(f.buyerProcessingFee).toBeGreaterThanOrEqual(actual(total));
      ex2(f.buyerProcessingFee - actual(total)).toBeLessThanOrEqual(1);
      ex2(total).toBe(item + ship + tax + f.buyerProcessingFee);
    }
  });
  it2("seller-paid: the buyer pays no processing and the seller's line is the fee on the whole charge", () => {
    const f = cf(2500, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 125, feeSplitMode: "seller_absorbed", extraChargeCents: 500 + 240 });
    ex2(f.buyerProcessingFee).toBe(0);
    ex2(f.buyerTotal).toBe(2500);
    ex2(f.sellerProcessingFee).toBe(actual(2500 + 500 + 240));
    ex2(f.sellerNet).toBe(2500 - 125 - f.sellerProcessingFee);
  });
  it2("the fixed 30 cents is charged once however many parts the charge has", () => {
    const one = cf(1000, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, feeSplitMode: "buyer", extraChargeCents: 0 });
    const parts = cf(400, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, feeSplitMode: "buyer", extraChargeCents: 600 });
    ex2(parts.buyerProcessingFee).toBe(one.buyerProcessingFee);
  });

  describe("buyer processing safeguard (Owner, Dec 12 2026)", () => {
    const bases = [[800, 115], [2000, 609], [20_000, 1750], [50, 0], [250_000, 20_000], [999, 1]] as const;
    it("never asks the buyer for more than 3% of the charge or more than the processor's own fee; the seller pays nothing", () => {
      for (const [item, extra] of bases) {
        const f = calculateFees(item, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 0, feeSplitMode: "buyer", extraChargeCents: extra, buyerProcessingCapRate: 0.03 });
        expect(f.buyerProcessingFee).toBeLessThanOrEqual(Math.floor((item + extra) * 0.03));
        expect(f.buyerProcessingFee).toBeLessThanOrEqual(f.processingFee);
        expect(f.sellerProcessingFee).toBe(0);
        expect(f.sellerNet).toBe(item);
        expect(f.companyProcessingFee).toBe(f.processingFee - f.buyerProcessingFee);
        expect(f.buyerTotal).toBe(item + f.buyerProcessingFee);
      }
    });
    it("a card that may not be asked pays no processing and PullBid Live absorbs it all", () => {
      const f = calculateFees(800, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 40, feeSplitMode: "buyer", extraChargeCents: 115, buyerProcessingCapRate: 0 });
      expect(f.buyerProcessingFee).toBe(0);
      expect(f.buyerTotal).toBe(800);
      expect(f.companyProcessingFee).toBe(f.processingFee);
      expect(f.sellerNet).toBe(760);
      expect(f.applicationFee).toBe(40);
    });
    it("without the safeguard the earlier calculation is unchanged", () => {
      const f = calculateFees(800, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 0, feeSplitMode: "buyer", extraChargeCents: 115 });
      expect(f.buyerProcessingFee).toBe(59);
      expect(f.companyProcessingFee).toBe(0);
    });
  });
});
