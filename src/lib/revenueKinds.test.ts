import { describe, expect, it } from "vitest";
import { buildSalesTaxReport, fallbackSalesTaxReport, isTaxLiabilityKind, splitRevenueSummary, withoutHeldTax } from "./revenueKinds";

const rows = [
  { kind: "marketplace_commission", total_cents: 1500, count: 2 },
  { kind: "refund_loss", total_cents: -200, count: 1 },
  { kind: "sales_tax_collected", total_cents: 1310, count: 4 },
  { kind: "sales_tax_refund", total_cents: -300, count: 1 },
];

describe("sales tax is never platform earnings", () => {
  it("keeps collected and refunded tax out of gross, losses and net", () => {
    const s = splitRevenueSummary(rows);
    expect(s.grossCents).toBe(1500);
    expect(s.lossesCents).toBe(-200);
    expect(s.netCents).toBe(1300);
    expect(Object.keys(s.byKind).some(isTaxLiabilityKind)).toBe(false);
  });

  it("reports tax held separately: collected minus refunded", () => {
    expect(splitRevenueSummary(rows).tax).toEqual({ collectedCents: 1310, refundedCents: 300, heldCents: 1010, entryCount: 5 });
  });

  it("a tax-only ledger shows zero earnings", () => {
    const s = splitRevenueSummary([{ kind: "sales_tax_collected", total_cents: 800, count: 1 }]);
    expect([s.grossCents, s.lossesCents, s.netCents]).toEqual([0, 0, 0]);
    expect(s.tax.heldCents).toBe(800);
  });

  it("a tax refund is not counted as a platform loss", () => {
    expect(splitRevenueSummary([{ kind: "sales_tax_refund", total_cents: -500, count: 1 }]).lossesCents).toBe(0);
  });
});

describe("withdrawable balance never includes held tax", () => {
  const raw = { netEarningsCents: 2310, pendingPayoutsCents: 0, completedPayoutsCents: 0, availableCents: 2310 };
  it("takes held tax out of earnings and the withdrawable amount", () => {
    expect(withoutHeldTax(raw, 1010)).toMatchObject({ netEarningsCents: 1300, availableCents: 1300 });
  });
  it("never goes below zero once earnings were already withdrawn", () => {
    expect(withoutHeldTax({ ...raw, completedPayoutsCents: 1300, pendingPayoutsCents: 500, availableCents: 510 }, 1010).availableCents).toBe(0);
  });
});

describe("tax report keeps divisions and test money apart", () => {
  const report = buildSalesTaxReport([
    { division: "marketplace", environment: "production", collected_cents: 800, refunded_cents: 0, held_cents: 800, entry_count: 1, all_time_held_cents: 800 },
    { division: "live", environment: "production", collected_cents: 300, refunded_cents: 300, held_cents: 0, entry_count: 2, all_time_held_cents: 0 },
    { division: "pb_bazaar", environment: "sandbox", collected_cents: 214, refunded_cents: 0, held_cents: 214, entry_count: 2, all_time_held_cents: 214 },
  ]);
  it("lists each division on its own line", () => {
    expect(report.divisions.map((d) => d.division)).toEqual(["marketplace", "live", "pb_bazaar"]);
  });
  it("leaves PB Bazaar test-mode tax out of the real-money totals", () => {
    expect(report.periodCollectedCents).toBe(1100);
    expect(report.periodHeldCents).toBe(800);
    expect(report.allTimeHeldCents).toBe(800);
  });
  it("marks the fallback report as not yet protected by the database", () => {
    const tax = splitRevenueSummary(rows).tax;
    expect(fallbackSalesTaxReport(tax, tax)).toMatchObject({ protectionActive: false, allTimeHeldCents: 1010, divisions: [] });
    expect(report.protectionActive).toBe(true);
  });
});
