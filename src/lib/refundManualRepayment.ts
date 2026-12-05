/**
 * Repaying a buyer when Stripe can no longer refund the original card (pure rules).
 * Applies only to a refund case that is "refund failed" and marked "must be refunded another way".
 * One repayment per case, for exactly the amount still owed, recorded by one staff member and
 * confirmed by a different one. The allowed ways of paying are a business decision: the list below
 * is provisional until the owner confirms it.
 */
export const MANUAL_REPAYMENT_METHODS = ["bank_transfer", "check", "payment_app", "other"] as const;
export type ManualRepaymentMethod = (typeof MANUAL_REPAYMENT_METHODS)[number];

export type ManualRepaymentInput = {
  amountCents: number; method: string; reference: string;
  /** The day the money left, YYYY-MM-DD. */
  sentOn: string; note?: string | null; staffId: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every reason the entry cannot be accepted; empty means it can. */
export function manualRepaymentProblems(p: ManualRepaymentInput & { stillOwedCents: number; nowMs: number }): string[] {
  const out: string[] = [];
  if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) out.push("The amount must be a whole number of cents above zero");
  else if (p.amountCents !== p.stillOwedCents) out.push(`The amount must be exactly what the buyer is still owed (${p.stillOwedCents} cents)`);
  if (!(MANUAL_REPAYMENT_METHODS as readonly string[]).includes(p.method)) out.push("Unknown way of paying");
  const ref = (p.reference ?? "").trim();
  if (ref.length < 4 || ref.length > 120) out.push("A payment reference of 4 to 120 characters is required");
  // A reference is the bank's or app's confirmation number, never a card or account number.
  if (/\d{13,19}/.test(ref.replace(/[\s-]/g, ""))) out.push("The reference must not contain a card or account number");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(p.sentOn) ? Date.parse(`${p.sentOn}T00:00:00Z`) : NaN;
  if (!Number.isFinite(day)) out.push("The payment date must be a real date");
  else if (day > p.nowMs + 86_400_000) out.push("The payment date cannot be in the future");
  if ((p.note ?? "").length > 500) out.push("The note is too long");
  if (!UUID.test(p.staffId)) out.push("Staff member not recognised");
  return out;
}

/** The second person must be a different staff member, and a repayment is confirmed once. */
export function manualRepaymentConfirmProblem(p: { recordedBy: string; confirmedBy: string | null; staffId: string }): string | null {
  if (p.confirmedBy) return "already_confirmed";
  if (!UUID.test(p.staffId)) return "Staff member not recognised";
  if (p.staffId.toLowerCase() === p.recordedBy.toLowerCase()) return "The repayment must be confirmed by a different staff member";
  return null;
}
