// Sales tax is money held for tax authorities: never earnings, never withdrawable.
// Mirrors public.platform_revenue_kind_is_tax() in the database.
export const TAX_LIABILITY_KINDS = ["sales_tax_collected", "sales_tax_refund"] as const;

export function isTaxLiabilityKind(kind: string): boolean {
  return (TAX_LIABILITY_KINDS as readonly string[]).includes(kind);
}

/**
 * Shipping adjustment fees collected from members are shipping money: protected in the Shipping Reserve, never company
 * income and never withdrawable (Owner, Dec 31 2026). Carrier adjustment LOSSES (negative) stay a company cost.
 */
export const PROTECTED_SHIPPING_KINDS = ["shipping_adjustment_fee"] as const;
export function isProtectedShippingRow(kind: string, cents: number): boolean {
  return (PROTECTED_SHIPPING_KINDS as readonly string[]).includes(kind) && cents > 0;
}

export type RevenueKindRow = { kind: string; total_cents?: number | string | null; count?: number | string | null };
export type KindTotals = Record<string, { total_cents: number; count: number }>;
export type LedgerTaxTotals = { collectedCents: number; refundedCents: number; heldCents: number; entryCount: number };

/** Splits per-kind ledger totals into earnings (gross, losses, net) and sales tax held. */
export function splitRevenueSummary(rows: RevenueKindRow[] | null | undefined) {
  const byKind: KindTotals = {};
  const tax: LedgerTaxTotals = { collectedCents: 0, refundedCents: 0, heldCents: 0, entryCount: 0 };
  let grossCents = 0;
  let lossesCents = 0;
  let protectedShippingCents = 0;
  for (const r of rows ?? []) {
    const cents = Number(r.total_cents || 0);
    const count = Number(r.count || 0);
    if (isTaxLiabilityKind(r.kind)) {
      if (r.kind === "sales_tax_collected") tax.collectedCents += cents;
      else tax.refundedCents += -cents;
      tax.heldCents += cents;
      tax.entryCount += count;
      continue;
    }
    if (isProtectedShippingRow(r.kind, cents)) { protectedShippingCents += cents; continue; }
    byKind[r.kind] = { total_cents: cents, count };
    if (cents >= 0) grossCents += cents;
    else lossesCents += cents;
  }
  return { byKind, grossCents, lossesCents, netCents: grossCents + lossesCents, tax, protectedShippingCents };
}

export type PlatformBalance = {
  netEarningsCents: number;
  pendingPayoutsCents: number;
  completedPayoutsCents: number;
  availableCents: number;
};

/** Used only while the database still counts tax as earnings: takes all-time held tax back out. */
export function withoutHeldTax(balance: PlatformBalance, allTimeHeldTaxCents: number): PlatformBalance {
  const netEarningsCents = balance.netEarningsCents - allTimeHeldTaxCents;
  return {
    ...balance,
    netEarningsCents,
    availableCents: Math.max(netEarningsCents - balance.pendingPayoutsCents - balance.completedPayoutsCents, 0),
  };
}

export type TaxDivisionRow = {
  division: string;
  environment: string;
  collectedCents: number;
  refundedCents: number;
  heldCents: number;
  entryCount: number;
  allTimeHeldCents: number;
};

export type SalesTaxReport = {
  /** True once the database itself keeps tax out of earnings, trends and the withdrawal limit. */
  protectionActive: boolean;
  periodCollectedCents: number;
  periodRefundedCents: number;
  periodHeldCents: number;
  allTimeHeldCents: number;
  divisions: TaxDivisionRow[];
};

/** Builds the owner tax report. Headline totals count real (production) money only; test-mode lines stay separate. */
export function buildSalesTaxReport(rows: any[] | null | undefined): SalesTaxReport {
  const divisions: TaxDivisionRow[] = (rows ?? []).map((r) => ({
    division: String(r.division),
    environment: String(r.environment),
    collectedCents: Number(r.collected_cents || 0),
    refundedCents: Number(r.refunded_cents || 0),
    heldCents: Number(r.held_cents || 0),
    entryCount: Number(r.entry_count || 0),
    allTimeHeldCents: Number(r.all_time_held_cents || 0),
  }));
  const real = divisions.filter((d) => d.environment === "production");
  const sum = (pick: (d: TaxDivisionRow) => number) => real.reduce((a, d) => a + pick(d), 0);
  return {
    protectionActive: true,
    periodCollectedCents: sum((d) => d.collectedCents),
    periodRefundedCents: sum((d) => d.refundedCents),
    periodHeldCents: sum((d) => d.heldCents),
    allTimeHeldCents: sum((d) => d.allTimeHeldCents),
    divisions,
  };
}

/** Report from ledger totals alone, for a database that does not have the tax report yet. */
export function fallbackSalesTaxReport(period: LedgerTaxTotals, allTime: LedgerTaxTotals): SalesTaxReport {
  return {
    protectionActive: false,
    periodCollectedCents: period.collectedCents,
    periodRefundedCents: period.refundedCents,
    periodHeldCents: period.heldCents,
    allTimeHeldCents: allTime.heldCents,
    divisions: [],
  };
}

export const TAX_DIVISION_LABEL: Record<string, string> = {
  marketplace: "Marketplace",
  live: "Live",
  pb_store: "PB Store",
  pb_bazaar: "PB Bazaar",
  unassigned: "Not linked to an order",
};
