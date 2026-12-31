// Seller Payout & Connect Fee Reserve (Owner approved BUILD ONLY, Dec 31 2026). Pure accounting rules.
// An internal record, not a separate bank account. It holds only proven collected withdrawal fees and Stripe's actual
// payout and Connect account charges. It is separate from commissions, card processing, shipping, tax, the Protection
// Reserve and every seller's own money, and nothing can be withdrawn from it.

export const RESERVE_KINDS = [
  "fee_collected", "fee_refunded",
  "provider_account_month", "provider_standard_payout", "provider_instant_payout", "provider_cost_refund",
  "liability_accrued", "liability_settled",
  "adjustment", "surplus_classified",
] as const;
export type ReserveKind = (typeof RESERVE_KINDS)[number];
export type ReserveLine = { id: number; environment: "live" | "sandbox"; kind: ReserveKind; amountCents: number; period: string | null; sellerId: string | null; payoutRequestId: string | null; providerRef: string | null; note: string | null; createdAt: string };

/** Each kind has one sign, so a line can never be entered the wrong way round. Adjustments may go either way. */
export const KIND_SIGN: Record<ReserveKind, 1 | -1 | 0> = {
  fee_collected: 1, fee_refunded: -1,
  provider_account_month: -1, provider_standard_payout: -1, provider_instant_payout: -1, provider_cost_refund: 1,
  liability_accrued: 1, liability_settled: -1, adjustment: 0, surplus_classified: -1,
};
export const KIND_LABEL: Record<ReserveKind, string> = {
  fee_collected: "Withdrawal fee collected", fee_refunded: "Withdrawal fee returned to seller",
  provider_account_month: "Stripe monthly active-account charge", provider_standard_payout: "Stripe standard payout charge", provider_instant_payout: "Stripe instant payout charge", provider_cost_refund: "Stripe charge returned",
  liability_accrued: "Charge expected, not yet billed", liability_settled: "Expected charge now billed or cancelled",
  adjustment: "Correction", surplus_classified: "Surplus classified to company earnings",
};
const COMMITMENT = new Set<ReserveKind>(["liability_accrued", "liability_settled"]);
export function lineProblem(l: Pick<ReserveLine, "kind" | "amountCents">): string | null {
  if (!Number.isSafeInteger(l.amountCents) || l.amountCents === 0) return "The amount must be a whole number of cents and not zero.";
  const sign = KIND_SIGN[l.kind];
  if (sign === 1 && l.amountCents < 0) return "This kind of line is always positive.";
  if (sign === -1 && l.amountCents > 0) return "This kind of line is always negative.";
  return null;
}

export type ReservePosition = {
  feesCollectedCents: number; feesRefundedCents: number; netFeesCents: number;
  accountMonthCents: number; standardPayoutCents: number; instantPayoutCents: number; costRefundsCents: number; providerCostsCents: number;
  adjustmentsCents: number; classifiedCents: number;
  /** Recorded fees less recorded charges, corrections and classified surplus. A record, not cash in a separate account. */
  balanceCents: number;
  /** Charges expected from Stripe that have not been billed yet. */
  commitmentsCents: number;
  shortfallCents: number;
  /** What is left above commitments and the Owner's target. Null while no target is approved: nothing can be classified. */
  surplusCents: number | null;
  targetCents: number | null;
  lines: number;
};

export function reservePosition(lines: readonly Pick<ReserveLine, "kind" | "amountCents">[], targetCents: number | null): ReservePosition {
  const sum = (...kinds: ReserveKind[]) => lines.filter((l) => kinds.includes(l.kind)).reduce((a, l) => a + l.amountCents, 0);
  const feesCollectedCents = sum("fee_collected"), feesRefundedCents = -sum("fee_refunded");
  const accountMonthCents = -sum("provider_account_month"), standardPayoutCents = -sum("provider_standard_payout"), instantPayoutCents = -sum("provider_instant_payout"), costRefundsCents = sum("provider_cost_refund");
  const providerCostsCents = accountMonthCents + standardPayoutCents + instantPayoutCents - costRefundsCents;
  const adjustmentsCents = sum("adjustment"), classifiedCents = -sum("surplus_classified");
  const netFeesCents = feesCollectedCents - feesRefundedCents;
  const balanceCents = lines.filter((l) => !COMMITMENT.has(l.kind)).reduce((a, l) => a + l.amountCents, 0);
  const commitmentsCents = Math.max(0, sum("liability_accrued", "liability_settled"));
  const free = balanceCents - commitmentsCents;
  return {
    feesCollectedCents, feesRefundedCents, netFeesCents, accountMonthCents, standardPayoutCents, instantPayoutCents, costRefundsCents, providerCostsCents,
    adjustmentsCents, classifiedCents, balanceCents, commitmentsCents,
    shortfallCents: Math.max(0, -free),
    surplusCents: targetCents === null ? null : Math.max(0, free - targetCents),
    targetCents, lines: lines.length,
  };
}

export const RESERVE_NOT_WITHDRAWABLE = "The Seller Payout & Connect Fee Reserve cannot be withdrawn. Nothing was changed.";
export const SURPLUS_DISABLED = "Classifying reserve surplus as company earnings is switched off until the Owner approves a target, a policy and a reconciliation. Nothing was changed.";

/** A Stripe charge on the platform account, read from Stripe's own balance records. */
export type ProviderFeeRecord = { id: string; createdAt: string; amountCents: number; currency: string; description: string | null };
export type ProposedEntry = { providerRef: string; at: string; kind: ReserveKind; amountCents: number; period: string | null; description: string };

/**
 * Proposed lines for Stripe charges that already happened. Only charges whose description names the Connect payout fee or
 * active-account billing are proposed; everything else (tax calculations, card processing) belongs to other records and
 * is left out. Nothing is posted: the Owner approves historical accounting separately.
 */
export function proposedHistoricalEntries(records: readonly ProviderFeeRecord[], alreadyRecorded: ReadonlySet<string>): { proposed: ProposedEntry[]; leftOut: number; /** Connect charges Stripe billed under a name this record has no kind for (for example an account debit charge): shown to the Owner, never guessed into a kind. */ unrecognizedConnect: { providerRef: string; description: string; amountCents: number }[] } {
  const proposed: ProposedEntry[] = []; const unrecognizedConnect: { providerRef: string; description: string; amountCents: number }[] = []; let leftOut = 0;
  for (const r of records) {
    const d = r.description ?? "";
    const connect = /^Connect \((\d{4}-\d{2})-\d{2} - \d{4}-\d{2}-\d{2}\): (.+)$/.exec(d);
    const kind: ReserveKind | null = !connect ? null : /^Active Account Billing$/i.test(connect[2]!) ? "provider_account_month" : /^Instant Payout/i.test(connect[2]!) ? "provider_instant_payout" : /^Payout Fee$/i.test(connect[2]!) ? "provider_standard_payout" : null;
    if (connect && !kind && !alreadyRecorded.has(r.id)) unrecognizedConnect.push({ providerRef: r.id, description: d, amountCents: r.amountCents });
    if (!kind || r.currency !== "usd" || !(r.amountCents < 0) || alreadyRecorded.has(r.id)) { leftOut++; continue; }
    proposed.push({ providerRef: r.id, at: r.createdAt, kind, amountCents: r.amountCents, period: connect![1]!, description: d });
  }
  return { proposed: proposed.sort((a, b) => a.at.localeCompare(b.at) || a.providerRef.localeCompare(b.providerRef)), leftOut, unrecognizedConnect };
}

/** Before and after, if the proposed lines were posted. Posting changes this reserve's record only; no seller or other balance. */
export function proposalImpact(current: ReservePosition, proposed: readonly ProposedEntry[]) {
  const change = proposed.reduce((a, p) => a + p.amountCents, 0);
  return { beforeBalanceCents: current.balanceCents, changeCents: change, afterBalanceCents: current.balanceCents + change, afterShortfallCents: Math.max(0, -(current.balanceCents + change - current.commitmentsCents)) };
}

const cell = (v: string | number | null) => { if (typeof v === "number") return String(v); const s = v === null ? "" : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
export function reserveCsv(lines: readonly ReserveLine[]): string {
  const head = ["id", "created_at", "environment", "kind", "amount_cents", "period", "seller_id", "payout_request_id", "provider_reference", "note"];
  return [head.join(","), ...lines.map((l) => [l.id, l.createdAt, l.environment, l.kind, l.amountCents, l.period, l.sellerId, l.payoutRequestId, l.providerRef, l.note].map(cell).join(","))].join("\n") + "\n";
}
