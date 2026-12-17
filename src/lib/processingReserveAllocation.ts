// What the Processing Reserve records for one payment. Used by processingReserveSync.server.ts after a payment has
// settled (Owner approval Dec 17 2026: accounting and reconciliation only; it moves no money and changes no fee, order
// or payout). Pure and deterministic so retries, repeated Stripe notices and several orders in one combined payment
// always produce the same lines with the same keys, and the record book (unique per environment + key) keeps one of each.
export type ReserveEnvironment = "live" | "sandbox";
export type ReserveLine = { environment: ReserveEnvironment; kind: "collected" | "expense" | "refund"; amountCents: number; entryKey: string; paymentIntentId: string; chargeId?: string; balanceTransactionId?: string; availableAt?: string };

export type ReservePayment = {
  environment: ReserveEnvironment; paymentIntentId: string;
  /** Buyer-paid processing on every order paid by this one payment (a combined Smart Checkout payment has several). */
  orders: { orderId: string; buyerProcessingCents: number }[];
  /** What Stripe actually deducted for this charge, from its balance transaction. Absent until Stripe reports it. */
  stripeFee?: { cents: number; chargeId: string; balanceTransactionId: string; availableOn?: string };
  /** Buyer-paid processing given back to the buyer, one entry per Stripe refund. */
  refunds?: { refundId: string; buyerProcessingCents: number }[];
};

const whole = (n: number) => Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;

/** One "collected" line per payment (never per order), one "expense" line per Stripe deduction, one "refund" line per refund. */
export function reserveLinesForPayment(p: ReservePayment): ReserveLine[] {
  if (!p.paymentIntentId) return [];
  const base = { environment: p.environment, paymentIntentId: p.paymentIntentId };
  const seen = new Set<string>(); let collected = 0;
  for (const o of p.orders) { if (seen.has(o.orderId)) continue; seen.add(o.orderId); collected += whole(o.buyerProcessingCents); }
  const lines: ReserveLine[] = [];
  if (collected > 0) lines.push({ ...base, kind: "collected", amountCents: collected, entryKey: `collected:${p.paymentIntentId}`, ...(p.stripeFee?.availableOn ? { availableAt: p.stripeFee.availableOn } : {}) });
  if (p.stripeFee && whole(p.stripeFee.cents) > 0) lines.push({ ...base, kind: "expense", amountCents: -whole(p.stripeFee.cents), entryKey: `expense:${p.stripeFee.balanceTransactionId}`, chargeId: p.stripeFee.chargeId, balanceTransactionId: p.stripeFee.balanceTransactionId });
  const refundSeen = new Set<string>(); let refunded = 0;
  for (const r of p.refunds ?? []) {
    if (refundSeen.has(r.refundId)) continue; refundSeen.add(r.refundId);
    // Never give back more processing than this payment collected.
    const amount = Math.min(whole(r.buyerProcessingCents), collected - refunded);
    if (amount <= 0) continue; refunded += amount;
    lines.push({ ...base, kind: "refund", amountCents: -amount, entryKey: `refund:${r.refundId}` });
  }
  return lines;
}

/** Collected minus Stripe's deduction for one payment: negative is a shortfall the company covers, positive stays in the reserve. */
export function reservePaymentDifference(lines: ReserveLine[]): number {
  return lines.filter((l) => l.kind !== "refund").reduce((sum, l) => sum + l.amountCents, 0);
}
