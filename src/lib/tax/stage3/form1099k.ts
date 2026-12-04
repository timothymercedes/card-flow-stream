// 1099-K reporting totals (held: used only behind the closed TAX_STAGE3_RELEASED switch).
export type SellerPayment = {
  sellerId: string;
  /** Gross amount of the payment, before fees, refunds or adjustments (IRS box 1a). */
  grossCents: number;
  /** ISO timestamp of the payment. The reporting year is the UTC calendar year. */
  paidAt: string;
  /** Seller's state, for state-level thresholds. */
  sellerState?: string | null;
  environment: "live" | "sandbox";
};
export type Threshold = { grossOverCents: number; transactionsOver: number };
export const FEDERAL_THRESHOLD: Threshold = { grossOverCents: 2_000_000, transactionsOver: 200 };

export type Seller1099K = {
  sellerId: string; year: number; grossCents: number; transactionCount: number;
  monthlyGrossCents: number[]; federalReportable: boolean; stateReportable: boolean; sellerState: string | null;
};

function over(t: Threshold, gross: number, count: number): boolean {
  return gross > t.grossOverCents && count > t.transactionsOver;
}

export function summarize1099K(
  payments: readonly SellerPayment[], year: number,
  opts: { federal?: Threshold; stateThresholds?: Readonly<Record<string, Threshold>> } = {},
): Seller1099K[] {
  const federal = opts.federal ?? FEDERAL_THRESHOLD;
  const bySeller = new Map<string, Seller1099K>();
  for (const p of payments) {
    if (p.environment !== "live") continue; // test payments are never reportable
    if (!Number.isInteger(p.grossCents) || p.grossCents <= 0) continue;
    const at = new Date(p.paidAt);
    if (Number.isNaN(at.getTime()) || at.getUTCFullYear() !== year) continue;
    let row = bySeller.get(p.sellerId);
    if (!row) {
      row = { sellerId: p.sellerId, year, grossCents: 0, transactionCount: 0, monthlyGrossCents: Array.from({ length: 12 }, () => 0), federalReportable: false, stateReportable: false, sellerState: null };
      bySeller.set(p.sellerId, row);
    }
    row.grossCents += p.grossCents;
    row.transactionCount += 1;
    const m = at.getUTCMonth();
    row.monthlyGrossCents[m] = (row.monthlyGrossCents[m] ?? 0) + p.grossCents;
    if (p.sellerState) row.sellerState = p.sellerState.trim().toUpperCase();
  }
  for (const row of bySeller.values()) {
    row.federalReportable = over(federal, row.grossCents, row.transactionCount);
    const st = row.sellerState ? opts.stateThresholds?.[row.sellerState] : undefined;
    row.stateReportable = st ? over(st, row.grossCents, row.transactionCount) : false;
  }
  return [...bySeller.values()].sort((a, b) => a.sellerId.localeCompare(b.sellerId));
}
