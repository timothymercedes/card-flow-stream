// Restricted production testing: real, low-value purchases between the Owner and individually authorized Admins
// before launch. Shared wording and small rules (safe for the browser). The limits themselves live in the database.
export const REAL_PAYMENT_WARNING = "REAL PAYMENT — ACTUAL MONEY WILL BE CHARGED.";
export type ProductionTestSettings = { enabled: boolean; max_merch_cents: number; max_total_cents: number; daily_tester_cents: number; overall_budget_cents: number; updated_at: string };
export const PRODUCTION_TEST_DEFAULTS = { max_merch_cents: 2500, max_total_cents: 5000, daily_tester_cents: 10000, overall_budget_cents: 30000 } as const;
/** The widest values the database accepts; a mistyped amount is refused here first with a clear sentence. */
export const PRODUCTION_TEST_BOUNDS = { max_merch_cents: [50, 50000], max_total_cents: [50, 100000], daily_tester_cents: [50, 500000], overall_budget_cents: [50, 1000000] } as const;

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** Why a real test payment was not started. Every refusal ends with the fact that nothing was charged. */
export function productionTestRefusal(reason: string, limitCents?: number, usedCents?: number): string {
  const tail = " No charge was made.";
  switch (reason) {
    case "disabled": return `Production testing is switched off.${tail}`;
    case "same_account": return `A tester cannot buy from their own account.${tail}`;
    case "not_authorized": return `Both the buyer and the seller must be Owner or Admin accounts the Owner has authorized for production testing.${tail}`;
    case "orders": return `This order is not available for a production test payment.${tail}`;
    case "merchandise_limit": return `Production test merchandise is limited to ${dollars(limitCents ?? 0)} per transaction.${tail}`;
    case "checkout_limit": return `A production test checkout, including shipping and tax, is limited to ${dollars(limitCents ?? 0)}.${tail}`;
    case "daily_limit": return `This would pass today's production testing limit of ${dollars(limitCents ?? 0)} per tester (${dollars(usedCents ?? 0)} already used today).${tail}`;
    case "overall_budget": return `This would pass the overall production testing budget of ${dollars(limitCents ?? 0)} (${dollars(usedCents ?? 0)} already used).${tail}`;
    default: return `The production testing limits could not be confirmed.${tail}`;
  }
}
/** Checks the Owner's limit form before it is sent: whole cents, in range, and each limit at least as large as the one before it. */
export function productionLimitsProblem(v: { max_merch_cents: number; max_total_cents: number; daily_tester_cents: number; overall_budget_cents: number }): string | null {
  const names: Record<keyof typeof PRODUCTION_TEST_BOUNDS, string> = { max_merch_cents: "Merchandise per transaction", max_total_cents: "Total per checkout", daily_tester_cents: "Daily limit per tester", overall_budget_cents: "Overall budget" };
  for (const key of Object.keys(PRODUCTION_TEST_BOUNDS) as (keyof typeof PRODUCTION_TEST_BOUNDS)[]) {
    const [lo, hi] = PRODUCTION_TEST_BOUNDS[key], n = v[key];
    if (!Number.isInteger(n) || n < lo || n > hi) return `${names[key]} must be between ${dollars(lo)} and ${dollars(hi)}.`;
  }
  if (v.max_total_cents < v.max_merch_cents) return "Total per checkout cannot be lower than merchandise per transaction.";
  if (v.daily_tester_cents < v.max_total_cents) return "The daily limit cannot be lower than the total per checkout.";
  if (v.overall_budget_cents < v.daily_tester_cents) return "The overall budget cannot be lower than the daily limit.";
  return null;
}
/** Dollars typed by the Owner to whole cents, or null when it is not a plain amount. */
export function centsFromDollars(text: string): number | null {
  const t = text.trim().replace(/^\$/, "");
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}
