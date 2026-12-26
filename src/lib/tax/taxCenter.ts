/** Owner Tax Center figures (pure). Sales tax is a liability held for tax authorities; nothing here is revenue or earnings. */
export type TaxDivision = "marketplace" | "live" | "pb_store" | "pb_bazaar" | "local_pickup";
export const TAX_CENTER_DIVISION_LABEL: Record<TaxDivision, string> = { marketplace: "Marketplace", live: "Live Auctions", pb_store: "PB Store", pb_bazaar: "PB Bazaar", local_pickup: "Local Pickup" };

export type TaxSale = {
  division: TaxDivision;
  /** Test-mode sales are listed apart and never counted as real liability. */
  test: boolean;
  /** Merchandise plus shipping, before tax. */
  saleCents: number;
  taxCents: number;
  /** null = this division does not record the tax part of its refunds. */
  refundedTaxCents: number | null;
  state: string | null;
  jurisdiction: string | null;
  provider: string | null;
};
export type TaxCenterRow = { division: TaxDivision; test: boolean; state: string; jurisdiction: string; source: string; sales: number; taxedSalesCents: number; untaxedSalesCents: number; collectedCents: number; refundedCents: number; heldCents: number };
export type TaxCenterTotals = { sales: number; taxedSalesCents: number; untaxedSalesCents: number; collectedCents: number; refundedCents: number; heldCents: number };

const whole = (v: number | null | undefined) => Math.max(0, Math.round(Number(v ?? 0)));
const SOURCE: Record<string, string> = { stripe_tax: "Stripe Tax", state_table: "Earlier flat estimate", exempt: "Recorded exempt", none: "No US tax (outside the US)" };
const zero = (): TaxCenterTotals => ({ sales: 0, taxedSalesCents: 0, untaxedSalesCents: 0, collectedCents: 0, refundedCents: 0, heldCents: 0 });
const add = (t: TaxCenterTotals, r: TaxCenterRow) => { t.sales += r.sales; t.taxedSalesCents += r.taxedSalesCents; t.untaxedSalesCents += r.untaxedSalesCents; t.collectedCents += r.collectedCents; t.refundedCents += r.refundedCents; t.heldCents += r.heldCents; };

export function buildTaxCenter(sales: readonly TaxSale[]) {
  const by = new Map<string, TaxCenterRow>();
  let refundsNotRecorded = false;
  for (const s of sales) {
    const tax = whole(s.taxCents), sale = whole(s.saleCents);
    const state = (s.state ?? "").trim().toUpperCase() || "Not recorded";
    const jurisdiction = (s.jurisdiction ?? "").trim() || (tax > 0 ? "Not recorded" : "No tax charged");
    const source = tax === 0 && !s.provider ? "No tax recorded" : SOURCE[s.provider ?? ""] ?? "Not recorded";
    const k = [s.division, s.test, state, jurisdiction, source].join("|");
    const row = by.get(k) ?? { division: s.division, test: s.test, state, jurisdiction, source, sales: 0, taxedSalesCents: 0, untaxedSalesCents: 0, collectedCents: 0, refundedCents: 0, heldCents: 0 };
    row.sales++;
    if (tax > 0) row.taxedSalesCents += sale; else row.untaxedSalesCents += sale;
    row.collectedCents += tax;
    if (s.refundedTaxCents == null) { if (tax > 0) refundsNotRecorded = true; } else row.refundedCents += Math.min(whole(s.refundedTaxCents), tax);
    row.heldCents = row.collectedCents - row.refundedCents;
    by.set(k, row);
  }
  const rows = [...by.values()].sort((a, b) => Number(a.test) - Number(b.test) || b.collectedCents - a.collectedCents || a.state.localeCompare(b.state) || a.jurisdiction.localeCompare(b.jurisdiction));
  const real = zero(), test = zero();
  const divisions = new Map<string, TaxCenterTotals & { division: TaxDivision; test: boolean }>();
  const states = new Map<string, TaxCenterTotals & { state: string }>();
  for (const r of rows) {
    add(r.test ? test : real, r);
    const dk = `${r.division}|${r.test}`;
    const d = divisions.get(dk) ?? { ...zero(), division: r.division, test: r.test };
    add(d, r); divisions.set(dk, d);
    if (!r.test) { const st = states.get(r.state) ?? { ...zero(), state: r.state }; add(st, r); states.set(r.state, st); }
  }
  return {
    rows, real, test, refundsNotRecorded,
    divisions: [...divisions.values()].sort((a, b) => Number(a.test) - Number(b.test) || b.collectedCents - a.collectedCents),
    states: [...states.values()].sort((a, b) => b.heldCents - a.heldCents || a.state.localeCompare(b.state)),
    /** Real sales that carried no tax: each needs a reason (no-tax state, outside the US, or made before tax was collected). */
    untaxedRealSales: rows.filter((r) => !r.test && r.untaxedSalesCents > 0).reduce((n, r) => n + r.sales, 0),
  };
}

const cell = (v: string | number) => { const s = String(v); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
const usd = (c: number) => (c / 100).toFixed(2);

/** Spreadsheet for the accountant: one line per division, state, jurisdiction and tax source. */
export function taxCenterCsv(rows: readonly TaxCenterRow[], year: number): string {
  const head = ["Year", "Division", "Mode", "Ship-to state", "Jurisdictions", "Worked out by", "Sales", "Taxed sales (USD)", "Untaxed sales (USD)", "Tax collected (USD)", "Tax refunded (USD)", "Tax held (USD)"];
  const lines = rows.map((r) => [year, TAX_CENTER_DIVISION_LABEL[r.division], r.test ? "Test mode (not real money)" : "Real", r.state, r.jurisdiction, r.source, r.sales, usd(r.taxedSalesCents), usd(r.untaxedSalesCents), usd(r.collectedCents), usd(r.refundedCents), usd(r.heldCents)].map(cell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}

/** Tax part of a refund on a sale that records one refunded amount only: the same share of the tax as of the whole payment. A full refund returns all of it. */
export function refundedTaxShare(taxCents: number, totalCents: number, refundedCents: number): number {
  const tax = whole(taxCents), total = whole(totalCents), back = whole(refundedCents);
  if (tax === 0 || total === 0 || back === 0) return 0;
  return back >= total ? tax : Math.min(tax, Math.round((tax * back) / total));
}

export type TaxPaymentLine = { code: string; name: string; heldCents: number; remittedCents: number; stillOwedCents: number };

/** Tax held for each state against what the Owner recorded as paid to it. Held tax with no state on record is listed apart and cannot be marked paid. */
export function taxPayments(states: readonly { state: string; heldCents: number }[], register: readonly { code: string; name: string; remittedCents: number }[]) {
  const held = new Map(states.map((s) => [s.state, whole(s.heldCents)]));
  const lines: TaxPaymentLine[] = [];
  let assigned = 0, remittedCents = 0;
  for (const r of register) {
    const h = held.get(r.code) ?? 0, paid = whole(r.remittedCents);
    assigned += h; remittedCents += paid;
    if (h > 0 || paid > 0) lines.push({ code: r.code, name: r.name, heldCents: h, remittedCents: paid, stillOwedCents: Math.max(0, h - paid) });
  }
  const heldCents = [...held.values()].reduce((n, v) => n + v, 0);
  const noStateCents = heldCents - assigned;
  lines.sort((a, b) => b.stillOwedCents - a.stillOwedCents || a.code.localeCompare(b.code));
  return { lines, heldCents, remittedCents, noStateCents, stillOwedCents: lines.reduce((n, l) => n + l.stillOwedCents, 0) + noStateCents };
}

/** Why a payment cannot be recorded, or null. A payment never exceeds the tax still held for that state. */
export function taxPaymentProblem(amountCents: number, stillOwedCents: number): string | null {
  if (!Number.isInteger(amountCents) || amountCents <= 0) return "Enter an amount above zero.";
  if (stillOwedCents <= 0) return "No tax is still held for this state, so there is nothing to record as paid.";
  if (amountCents > stillOwedCents) return `Only $${usd(stillOwedCents)} is still held for this state. Enter that amount or less.`;
  return null;
}
