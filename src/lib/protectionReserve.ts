/** Protection Reserve figures (pure, client-safe). The reserve is PullBid Live's own money; it is never a fee. */
export const DEFAULT_RESERVE_BPS = 1000; // 10% of earned commission
export function reserveContributionCents(commissionCents: number, allocationBps: number): number {
  const bps = Math.round(allocationBps);
  if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) throw new Error("Allocation must be between 0% and 100%");
  return Math.round((Math.round(commissionCents) * bps) / 10_000);
}
export const bpsToPercent = (bps: number) => Math.round(bps) / 100;
export const percentToBps = (percent: number) => Math.round(percent * 100);

export type ReserveOverview = {
  allocation_bps: number; active_from: string | null; accrued_cents: number; funded_cents: number; not_yet_funded_cents: number;
  lifetime_contributions_cents: number; lifetime_used_cents: number;
  contributions_today_cents: number; contributions_week_cents: number; contributions_month_cents: number; contributions_year_cents: number;
  used_refund_cents: number; used_chargeback_cents: number; used_fraud_cents: number; used_protection_program_cents: number; used_other_cents: number;
  entries: number; commission_entries_missing: number;
};
export type ReserveEntry = { id: string; created_at: string; entry_kind: string; category: string | null; accrued_cents: number; funded_cents: number; allocation_bps: number | null; order_id: string | null; reference: string | null; note: string | null };
export const RESERVE_USE_CATEGORIES = [
  { key: "refund", label: "Refund-related loss" }, { key: "chargeback", label: "Chargeback loss or dispute fee" }, { key: "fraud", label: "Fraud-related loss" },
  { key: "protection_program", label: "Buyer and Seller Protection claim" }, { key: "other", label: "Other documented transaction loss" },
] as const;
const ENTRY_LABEL: Record<string, string> = { contribution: "Set aside from commission", contribution_reversal: "Returned (commission given back)", use: "Paid out", adjustment: "Adjustment", funding: "Company money moved" };
export const reserveEntryLabel = (kind: string) => ENTRY_LABEL[kind] ?? kind;

/** CSV for the Owner's export. Every value is quoted so notes with commas or quotes stay intact. */
export function reserveCsv(entries: ReserveEntry[]): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = entries.map((e) => [e.created_at, reserveEntryLabel(e.entry_kind), e.category ?? "", (e.accrued_cents / 100).toFixed(2), (e.funded_cents / 100).toFixed(2), e.allocation_bps == null ? "" : `${bpsToPercent(e.allocation_bps)}%`, e.order_id ?? "", e.reference ?? "", e.note ?? ""].map(q).join(","));
  return ["Date,Entry,Category,Change to reserve (USD),Change to funded money (USD),Share of commission,Order,Reference,Note".split(",").map(q).join(","), ...rows].join("\r\n");
}
