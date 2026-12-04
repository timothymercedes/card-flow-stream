// Owner's 1099-K review export (held: used only behind the closed TAX_STAGE3_RELEASED switch).
// Turns the yearly per-seller totals into a spreadsheet file and lists sellers who cross a
// reporting line without a tax identity on record. Holds no full tax ID: last four digits only.
import type { Seller1099K } from "./form1099k";

export type IdentityOnFile = { sellerId: string; legalName: string; tinType: string; tinLast4: string; verified: boolean };

/** Spreadsheet-safe cell: quoted, and never starting with a formula character. */
export function csvCell(v: string | number | boolean | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
const dollars = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function build1099KExport(rows: readonly Seller1099K[], identities: readonly IdentityOnFile[]) {
  const byId = new Map(identities.map((i) => [i.sellerId, i]));
  const header = ["Seller", "Year", "Legal name", "Tax ID type", "Tax ID last 4", "Tax ID verified", "State", "Gross payments", "Payments", ...MONTHS, "Federal form needed", "State form needed", "Action needed"];
  const missingIdentity: string[] = [];
  const unverifiedIdentity: string[] = [];
  const lines = rows.map((r) => {
    const id = byId.get(r.sellerId);
    const reportable = r.federalReportable || r.stateReportable;
    let action = "";
    if (reportable && !id) { missingIdentity.push(r.sellerId); action = "Collect tax form before filing"; }
    else if (reportable && id && !id.verified) { unverifiedIdentity.push(r.sellerId); action = "Tax ID not yet verified"; }
    return [r.sellerId, r.year, id?.legalName ?? "", id?.tinType ?? "", id?.tinLast4 ?? "", id ? id.verified : "", r.sellerState ?? "", dollars(r.grossCents), r.transactionCount,
      ...r.monthlyGrossCents.map(dollars), r.federalReportable ? "yes" : "no", r.stateReportable ? "yes" : "no", action].map(csvCell).join(",");
  });
  const monthSums = rows.reduce((n, r) => n + r.monthlyGrossCents.reduce((a, b) => a + b, 0), 0);
  const gross = rows.reduce((n, r) => n + r.grossCents, 0);
  if (monthSums !== gross) throw new Error("Monthly amounts do not add up to the yearly totals");
  return {
    csv: [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n",
    totals: { sellers: rows.length, grossCents: gross, federalForms: rows.filter((r) => r.federalReportable).length, stateForms: rows.filter((r) => r.stateReportable).length },
    missingIdentity, unverifiedIdentity,
  };
}
