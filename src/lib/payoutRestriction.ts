/** Grounds for a temporary payout reduction, as the database records them (seller_payout_restrictions.reasons). */
export const PAYOUT_REDUCTION_REASONS: Record<string, string> = {
  refund_rate: "A high share of refunded orders in the last 90 days",
  dispute_rate: "A high share of disputed orders in the last 90 days",
  late_rate: "A high share of late shipments in the last 90 days",
  unscanned_labels: "Shipping labels the carrier never scanned",
  insurance_claims: "Repeated shipping insurance claims",
};

/** An approved appeal keeps the full share for this many days while the account is reviewed (mirrors lift_payout_restriction). */
export const APPEAL_REVIEW_DAYS = 30;

export type PayoutReduction = { id: string; pct: number; reasons: string[]; started_at: string };

/** Plain sentences for the grounds; an unknown code is shown as a general risk indicator, never as raw text. */
export function reductionReasons(codes: readonly string[] | null | undefined): string[] {
  const out = (codes ?? []).map((c) => PAYOUT_REDUCTION_REASONS[c] ?? "Account risk indicators");
  return [...new Set(out)];
}

/** What a seller reads on the Appeals page for one open reduction. */
export function reductionNotice(r: PayoutReduction): { label: string; detail: string } {
  const why = reductionReasons(r.reasons);
  return {
    label: `Payout share temporarily reduced to ${r.pct}%`,
    detail: `${(why.length ? why : ["Account risk indicators"]).join(". ")}. Orders outside your control are not counted. Your share returns to 100% automatically once this improves, and the rest of each order becomes available then.`,
  };
}

/** A staff member may approve a payout appeal only for a reduction that belongs to the appealing seller, and never their own. */
export function mayLiftReduction(input: { appealUserId: string; reductionSellerId: string | null; staffId: string }): boolean {
  return !!input.reductionSellerId && input.reductionSellerId === input.appealUserId && input.staffId !== input.appealUserId;
}
