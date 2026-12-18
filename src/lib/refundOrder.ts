/**
 * Refund order for Separate Charges and Transfers (pure, integer cents).
 * Rule: take back the seller's share first, confirm it, and only then refund the buyer.
 */
export type RefundEnvironment = "sandbox" | "live";
export type TransferState = { id: string; amountCents: number; reversedCents: number; created: number };
export type ReversalStep = { transferId: string; amountCents: number; reversedBeforeCents: number };
export type RefundPlan = {
  refundCents: number;
  /** Seller money still released on this charge before the plan runs. */
  transferredCents: number;
  /** What must be reversed in total once this refund is counted. */
  targetReversedCents: number;
  /** What this refund still has to take back from the seller. */
  reversalCents: number;
  steps: ReversalStep[];
};

const whole = (n: number, name: string) => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be whole cents`);
  return n;
};

export function refundCaseKey(key: string): string {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new Error("Invalid refund case");
  return key;
}

/**
 * The seller gives back the refunded share of everything released to them on this charge,
 * counted across all refunds so far, rounded up so the platform is never left short.
 */
export function planRefund(p: { chargeCents: number; alreadyRefundedCents: number; refundCents: number; transfers: TransferState[] }): RefundPlan {
  const charge = whole(p.chargeCents, "charge"), already = whole(p.alreadyRefundedCents, "refunded"), refund = whole(p.refundCents, "refund");
  if (charge === 0 || refund === 0) throw new Error("Nothing to refund");
  if (already + refund > charge) throw new Error("Refund exceeds the charge");
  let transferred = 0, reversed = 0;
  for (const t of p.transfers) {
    whole(t.amountCents, "transfer"); whole(t.reversedCents, "reversed");
    if (t.reversedCents > t.amountCents) throw new Error("Reversed exceeds transferred");
    transferred += t.amountCents; reversed += t.reversedCents;
  }
  const target = Math.min(transferred, Math.ceil((transferred * (already + refund)) / charge));
  let left = Math.max(0, target - reversed);
  const reversalCents = left;
  const steps: ReversalStep[] = [];
  // Newest release first, never above what each transfer still holds.
  for (const t of [...p.transfers].sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1))) {
    if (left === 0) break;
    const take = Math.min(left, t.amountCents - t.reversedCents);
    if (take > 0) { steps.push({ transferId: t.id, amountCents: take, reversedBeforeCents: t.reversedCents }); left -= take; }
  }
  if (left > 0) throw new Error("Reversal exceeds released funds");
  return { refundCents: refund, transferredCents: transferred, targetReversedCents: target, reversalCents, steps };
}

/** Same case, same transfer, same starting point and amount: a retry can never reverse twice. */
export function reversalIdempotencyKey(env: RefundEnvironment, caseKey: string, s: ReversalStep): string {
  return `refund-reversal:${env}:${refundCaseKey(caseKey)}:${s.transferId}:${s.reversedBeforeCents}:${s.amountCents}`;
}

/** One buyer refund per case, however often it is retried. */
export function buyerRefundIdempotencyKey(env: RefundEnvironment, caseKey: string): string {
  return `order-refund:${env}:${refundCaseKey(caseKey)}`;
}

/** The last 5% of a seller's earnings on an order is never released. */
export function reserveCents(sellerNetCents: number): number {
  const net = whole(sellerNetCents, "seller net");
  return net - Math.floor((net * 95) / 100);
}
/** `fullRelease`: the database runs the 100% rule (payout_tier_pct(0) = 100), so there is no reserved 5% to protect. */
export function reserveProtected(sellerNetCents: number, releasedCents: number, fullRelease = false): boolean {
  if (fullRelease) return whole(releasedCents, "released") <= whole(sellerNetCents, "seller net");
  return whole(releasedCents, "released") <= whole(sellerNetCents, "seller net") - reserveCents(sellerNetCents);
}
