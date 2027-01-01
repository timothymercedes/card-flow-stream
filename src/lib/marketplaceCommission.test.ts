import { describe, expect, it } from "vitest";
import { computeCommission, trustedCommissionRate } from "./marketplaceCommission";
import { calculateFees } from "./stripe.server";

describe("marketplace commission is server-derived", () => {
  it("ignores a buyer-forged 0.1% commission rate", () => {
    expect(trustedCommissionRate(0.001)).toBe(0.08);
  });
  it("ignores a buyer-forged zero commission rate", () => {
    expect(trustedCommissionRate(0)).toBe(0.08);
  });
  it("forged rate cannot inflate seller payout at checkout", () => {
    const honest = calculateFees(10000, { commissionRate: trustedCommissionRate(undefined) });
    const forged = calculateFees(10000, { commissionRate: trustedCommissionRate(0) });
    expect(forged.commissionCents).toBe(800);
    expect(forged.sellerNet).toBe(honest.sellerNet);
  });
  it("fallback for $100 with no recorded rate: the Standard 8%, never the retired 5%", () => {
    expect(computeCommission(10000)).toEqual({ commissionRate: 0.08, commissionCents: 800, sellerGrossCents: 9200 });
  });
});
