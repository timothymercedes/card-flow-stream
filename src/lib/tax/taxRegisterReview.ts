/**
 * Reviewing the state tax register in one pass (pure, client-safe): comparing it with Stripe's own registrations,
 * checking a change applied to many jurisdictions at once, and the threshold alert the Owner is told about.
 * Nothing here decides a legal status: Stripe's list and the Owner's recorded decisions are the only sources.
 */
import type { TaxRegisterStatus } from "./taxRegister";

/** type is Stripe's own kind of registration; only "state_sales_tax" is a sales-tax registration. */
export type StripeRegistration = { state: string; status: string; id: string; activeFrom: string | null; type: string };
export const STATE_SALES_TAX = "state_sales_tax";
export type RegisterRowLite = { code: string; status: string; registeredOn: string | null; stripeRegistrationId: string | null };
export type StripeSyncReview = {
  /** Collecting in Stripe, not yet recorded as registered here (or recorded without Stripe's reference). */
  toRecord: { code: string; registeredOn: string | null; stripeRegistrationId: string }[];
  /** Recorded as registered here, but Stripe is not collecting there: checkout to these places stops. */
  missingInStripe: string[];
  matched: string[];
};

/** Only an active state sales-tax registration counts (never a delivery fee, lease, amusement or communications tax); a scheduled or expired one is never recorded as registered. */
export function reviewStripeRegistrations(rows: readonly RegisterRowLite[], regs: readonly StripeRegistration[]): StripeSyncReview {
  const active = new Map<string, StripeRegistration>();
  for (const r of regs) if (r.status === "active" && r.type === STATE_SALES_TAX && /^[A-Z]{2}$/.test(r.state) && !active.has(r.state)) active.set(r.state, r);
  const out: StripeSyncReview = { toRecord: [], missingInStripe: [], matched: [] };
  for (const row of rows) {
    const reg = active.get(row.code);
    if (!reg) { if (row.status === "registered") out.missingInStripe.push(row.code); continue; }
    if (row.status === "registered" && row.stripeRegistrationId === reg.id) out.matched.push(row.code);
    else out.toRecord.push({ code: row.code, registeredOn: row.registeredOn ?? reg.activeFrom, stripeRegistrationId: reg.id });
  }
  return out;
}

export type BulkRegisterChange = { status?: TaxRegisterStatus; reason?: string | null; nexusSalesCents?: number | null; nexusTransactions?: number | null; warnAtPct?: number };

/** Why a change to many jurisdictions cannot be saved, or null when it can. */
export function bulkChangeProblem(change: BulkRegisterChange, selected: number): string | null {
  if (selected < 1) return "Select at least one state.";
  if (Object.keys(change).length === 0) return "Choose something to change.";
  if (change.status === "registered") return "A registration is recorded one state at a time, from Stripe's list or with its own date.";
  if (change.status && change.status !== "unknown" && (change.reason ?? "").trim().length < 10) return "Write a reason of at least 10 characters for this status.";
  return null;
}

/** The database's own fields for a bulk change; a field that is not being changed is left out so each state keeps its value. */
export function bulkPatch(change: BulkRegisterChange): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (change.status) p["status"] = change.status;
  if (change.reason !== undefined) p["reason"] = change.reason?.trim() || null;
  if (change.nexusSalesCents !== undefined) p["nexus_sales_cents"] = change.nexusSalesCents;
  if (change.nexusTransactions !== undefined) p["nexus_transactions"] = change.nexusTransactions;
  if (change.warnAtPct !== undefined) p["warn_at_pct"] = change.warnAtPct;
  return p;
}

export type NexusAlert = "none" | "approaching" | "reached" | "threshold_not_set";

/** Same rule as the Tax Center's own figures (owner_tax_nexus_progress): the higher of the sales and payment-count percentages. */
export function nexusAlert(row: { status: string; nexusSalesCents: number | null; nexusTransactions: number | null; warnAtPct: number }, salesCents: number, transactions: number): { alert: NexusAlert; pct: number | null } {
  const bySales = row.nexusSalesCents ? Math.floor((salesCents * 100) / row.nexusSalesCents) : null;
  const byCount = row.nexusTransactions ? Math.floor((transactions * 100) / row.nexusTransactions) : null;
  const pct = bySales == null ? byCount : byCount == null ? bySales : Math.max(bySales, byCount);
  if (row.status === "registered" || row.status === "no_sales_tax") return { alert: "none", pct };
  if (pct == null) return { alert: "threshold_not_set", pct };
  return { alert: pct >= 100 ? "reached" : pct >= row.warnAtPct ? "approaching" : "none", pct };
}

export function nexusAlertBody(name: string, alert: "approaching" | "reached", pct: number): string {
  return alert === "reached"
    ? `Sales tax: ${name} has reached your registration threshold (${pct}%). Review it with your tax adviser in the Tax Center.`
    : `Sales tax: ${name} is at ${pct}% of your registration threshold. Review it with your tax adviser before it is reached.`;
}
