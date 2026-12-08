import { describe, expect, it } from "vitest";
import { DEFAULT_RESERVE_BPS, percentToBps, reserveContributionCents, reserveCsv } from "./protectionReserve";

describe("Protection Reserve", () => {
  it("starts at 10% of PullBid Live's earned commission", () => {
    expect(DEFAULT_RESERVE_BPS).toBe(1000);
    expect(reserveContributionCents(1_000, DEFAULT_RESERVE_BPS)).toBe(100);
    // $100 sale at 5% commission: $5.00 commission, $0.50 to the reserve; buyer and seller amounts are untouched.
    expect(reserveContributionCents(500, DEFAULT_RESERVE_BPS)).toBe(50);
  });
  it("commission given back gives back its share", () => {
    expect(reserveContributionCents(-1_000, 1000)).toBe(-100);
  });
  it("refuses an allocation outside 0% to 100%", () => {
    expect(() => reserveContributionCents(1_000, 10_001)).toThrow();
    expect(() => reserveContributionCents(1_000, -1)).toThrow();
    expect(percentToBps(12.5)).toBe(1250);
  });
  it("exports notes with commas and quotes intact", () => {
    const csv = reserveCsv([{ id: "1", created_at: "2026-12-08T10:00:00Z", entry_kind: "use", category: "chargeback", accrued_cents: -120, funded_cents: -120, allocation_bps: null, order_id: null, reference: null, note: 'Lost "case", order 7' }]);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv).toContain('"Lost ""case"", order 7"');
    expect(csv).toContain('"-1.20"');
  });
});
