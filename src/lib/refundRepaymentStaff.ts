/**
 * Staff screen for repaying a buyer whose card refund failed for good (pure rules, safe in the browser).
 * The screen stays closed until the owner releases it AND the repayment records exist in the database.
 * Two different staff members are always needed: one records the repayment, another confirms it.
 */
import { MANUAL_REPAYMENT_METHODS, manualRepaymentProblems, type ManualRepaymentMethod } from "@/lib/refundManualRepayment";

export const REPAYMENT_STAFF_ROLES = ["owner", "admin"] as const;
export const METHOD_LABELS: Record<ManualRepaymentMethod, string> = { bank_transfer: "Bank transfer", check: "Cheque", payment_app: "Payment app", other: "Other" };
export { MANUAL_REPAYMENT_METHODS };

export type RepaymentRecord = {
  amountCents: number; method: string; reference: string; sentOn: string; note: string | null;
  recordedBy: string; recordedByName: string; recordedAt: string;
  confirmedBy: string | null; confirmedByName: string | null; confirmedAt: string | null;
};
export type RepaymentCase = {
  caseKey: string; environment: "sandbox" | "live"; orderId: string;
  /** Exactly what the buyer is still owed. A repayment for any other amount is refused. */
  owedCents: number; failedAt: string | null;
  history: { at: string; text: string }[];
  repayment: RepaymentRecord | null;
};
export type RepaymentQueue = { active: boolean; notice: string | null; viewerId: string; cases: RepaymentCase[] };

/** Why the screen is closed, or null when it is open. The release value must be exactly "true". */
export function repaymentScreenNotice(p: { released: string | undefined; storageReady: boolean }): string | null {
  if (p.released !== "true") return "Not switched on. Manual repayments wait for the owner's approval; nothing can be recorded here.";
  if (!p.storageReady) return "Not switched on. The repayment records have not been set up in the database yet; nothing can be recorded here.";
  return null;
}
export function canUseRepaymentScreen(roles: readonly string[] | null | undefined): boolean {
  return (roles ?? []).some((r) => (REPAYMENT_STAFF_ROLES as readonly string[]).includes(String(r)));
}

export type RepaymentStage = "waiting" | "needs_confirmation" | "confirmed";
export function repaymentStage(c: Pick<RepaymentCase, "repayment">): RepaymentStage {
  if (!c.repayment) return "waiting";
  return c.repayment.confirmedBy ? "confirmed" : "needs_confirmation";
}
/** Whether this viewer may press Confirm, and the reason when not. */
export function confirmBlocker(c: Pick<RepaymentCase, "repayment">, viewerId: string): string | null {
  if (!c.repayment) return "No repayment is recorded yet";
  if (c.repayment.confirmedBy) return "Already confirmed";
  if (c.repayment.recordedBy.toLowerCase() === viewerId.toLowerCase()) return "You recorded this repayment. A different staff member must confirm it.";
  return null;
}

/** "50", "50.5" or "$50.00" -> cents; anything else (more than two decimals, signs, letters) -> null. */
export function dollarsToCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
export const centsToDollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type RepaymentForm = { amount: string; method: string; reference: string; sentOn: string; note: string };
/** Problems to show before anything is sent to the server; the server and the database check again. */
export function repaymentFormProblems(f: RepaymentForm, c: Pick<RepaymentCase, "owedCents">, staffId: string, nowMs: number): string[] {
  const cents = dollarsToCents(f.amount);
  if (cents == null) return ["Enter the amount in dollars and cents, for example 50.00"];
  return manualRepaymentProblems({ amountCents: cents, method: f.method, reference: f.reference, sentOn: f.sentOn, note: f.note || null, staffId, stillOwedCents: c.owedCents, nowMs })
    .map((p) => p.replace(/\((\d+) cents\)/, (_m, n: string) => `(${centsToDollars(Number(n))})`));
}
