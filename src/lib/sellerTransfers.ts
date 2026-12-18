/**
 * Separate Charges and Transfers rules (pure, integer cents).
 * The platform owns every buyer charge; a seller is paid later by a transfer whose
 * amount is decided by the payout rules in the database, never by this file.
 */
export type TransferEnvironment = "sandbox" | "live";

/** Stable per payout request, so a retried release can never pay twice. */
export function transferIdempotencyKey(environment: TransferEnvironment, payoutRequestId: string): string {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(payoutRequestId)) throw new Error("Invalid payout request");
  return `seller-transfer:${environment}:${payoutRequestId}`;
}

/** Groups a buyer charge with the seller transfers later made from it. */
export function transferGroupFor(orderIds: string[]): string {
  const first = [...orderIds].sort()[0];
  if (!first) throw new Error("No orders");
  return `orders_${first}`;
}

const cents = (n: number, name: string) => {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be whole cents`);
  return n;
};

/**
 * Released seller money to take back for a buyer refund: the refunded share of what the
 * seller has received, never more than the seller still holds. Rounds up so the platform
 * is not left short by a fraction of a cent.
 */
export function reversalForRefundCents(p: { refundCents: number; chargeCents: number; transferredCents: number; alreadyReversedCents: number }): number {
  const refund = cents(p.refundCents, "refund"), charge = cents(p.chargeCents, "charge");
  const transferred = cents(p.transferredCents, "transferred"), reversed = cents(p.alreadyReversedCents, "reversed");
  if (charge === 0 || refund > charge) throw new Error("Refund exceeds the charge");
  if (reversed > transferred) throw new Error("Reversed exceeds transferred");
  const share = Math.ceil((transferred * refund) / charge);
  return Math.min(share, transferred - reversed);
}

/** Splits one reversal across the seller's transfers, newest first, never above what each still holds. */
export function allocateReversal(amountCents: number, transfers: { id: string; amountCents: number; reversedCents: number }[]): { id: string; amountCents: number }[] {
  let left = cents(amountCents, "amount");
  const out: { id: string; amountCents: number }[] = [];
  for (const t of transfers) {
    if (left === 0) break;
    const take = Math.min(left, Math.max(0, t.amountCents - t.reversedCents));
    if (take > 0) { out.push({ id: t.id, amountCents: take }); left -= take; }
  }
  if (left > 0) throw new Error("Reversal exceeds released funds");
  return out;
}

/** The earlier steps by lifetime deliveries (10/30/70/95). Used by no app path; the database's payout_tier_pct is the authority and returns 100 once the Dec 18 2026 rule is applied. */
export function payoutTierPct(lifetimeDeliveries: number): 10 | 30 | 70 | 95 {
  if (lifetimeDeliveries >= 100) return 95;
  if (lifetimeDeliveries >= 75) return 70;
  if (lifetimeDeliveries >= 50) return 30;
  return 10;
}

/** What may still be released on one order at the seller's current tier, after what was already released. */
export function releasableCents(sellerNetCents: number, lifetimeDeliveries: number, alreadyReleasedCents: number): number {
  const entitled = Math.floor((cents(sellerNetCents, "seller net") * payoutTierPct(lifetimeDeliveries)) / 100);
  return Math.max(0, entitled - cents(alreadyReleasedCents, "released"));
}
