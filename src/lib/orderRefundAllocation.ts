/**
 * How much of one payment belongs to one order when it is refunded (pure, integer cents).
 * One payment can cover several orders. Each order keeps the exact share it was charged
 * (final_charged_total_cents, stamped at checkout: item, shipping, tax, fees, insurance, discounts already applied),
 * so refunding one order returns that share only and never touches its siblings.
 * Nothing here invents a share: when the recorded shares do not add up to the charge, the refund is refused for review.
 */
export type RefundOrderRow = { id: string; final_charged_total_cents?: number | null; seller_payout_amount?: number | string | null };
export type ProviderRefund = { id: string; amountCents: number; status: string | null; orderId: string | null };
/**
 * A payment whose money was sent on to the seller (today's real-sale model). The provider sends the seller the whole
 * charge and then takes PullBid Live's kept amount (the fee) back out of it, so a refund takes the order's whole share
 * back from the seller and must hand back the kept amount for that order, leaving the seller down exactly their earnings.
 */
export type SellerRouting = { feeCents: number; feeRefundedCents: number; feeRefundedForOrderCents: number };

export type RefundPlan =
  | { kind: "refund"; refundCents: number; returnKeptCents: number; allocatedCents: number; keptBasis: "recorded" | "proportional" | "none" }
  | { kind: "already"; refundIds: string[]; allocatedCents: number; returnKeptCents: number; keptBasis: "recorded" | "proportional" | "none"; refundCents?: number }
  | { kind: "refused"; reason: string };

const whole = (v: unknown): number => { const n = Math.round(Number(v ?? 0)); return Number.isFinite(n) && n > 0 ? n : 0; };
const counts = (r: ProviderRefund) => r.status !== "failed" && r.status !== "canceled";
export const REVIEW = "This refund needs staff review: ";

/** Each order's recorded share of the charge, or null when the records do not add up to what was charged. */
export function allocatedShares(orders: RefundOrderRow[], chargeCents: number): Map<string, number> | null {
  if (orders.length === 0 || whole(chargeCents) === 0) return null;
  const only = orders[0];
  if (orders.length === 1 && only) return new Map([[only.id, whole(chargeCents)]]);
  const shares = new Map<string, number>();
  let sum = 0;
  for (const o of orders) {
    const share = whole(o.final_charged_total_cents);
    if (share === 0) return null;
    shares.set(o.id, share); sum += share;
  }
  return sum === whole(chargeCents) ? shares : null;
}

/** Cents already returned (or on their way) under each order's name, capped at that order's share. */
export function refundedByOrder(shares: Map<string, number>, refunds: ProviderRefund[], onlyConfirmed = false): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of refunds) {
    if (!r.orderId || !shares.has(r.orderId)) continue;
    if (onlyConfirmed ? r.status !== "succeeded" : !counts(r)) continue;
    out.set(r.orderId, Math.min(shares.get(r.orderId) ?? 0, (out.get(r.orderId) ?? 0) + whole(r.amountCents)));
  }
  return out;
}

export function planOrderRefund(p: {
  orderId: string; orders: RefundOrderRow[]; chargeCents: number; chargeRefundedCents: number;
  refunds: ProviderRefund[]; routing: SellerRouting | null;
  /** A partial refund, such as a delivered return. Omit for the order's full remaining share. */
  requestedCents?: number;
}): RefundPlan {
  const shares = allocatedShares(p.orders, p.chargeCents);
  const allocated = shares?.get(p.orderId);
  if (!shares || !allocated) {
    return { kind: "refused", reason: `${REVIEW}this payment covers several orders and their original shares do not add up to the amount charged, so nothing was refunded.` };
  }
  const mine = p.refunds.filter((r) => r.orderId === p.orderId && counts(r));
  const returned = Math.min(allocated, mine.reduce((s, r) => s + whole(r.amountCents), 0));
  if (p.requestedCents != null && (!Number.isSafeInteger(p.requestedCents) || p.requestedCents <= 0)) return { kind: "refused", reason: `${REVIEW}the requested refund must be a positive whole-cent amount.` };
  const remaining = allocated - returned;
  const alreadyRequested = p.requestedCents != null && returned >= p.requestedCents;
  const refundCents = alreadyRequested ? 0 : p.requestedCents ?? remaining;
  if (refundCents > remaining) return { kind: "refused", reason: `${REVIEW}the requested return is larger than this order's remaining share, so nothing was refunded.` };
  // PullBid Live's kept amount for this order: the charged share minus the seller's recorded earnings when those add up
  // to the fee actually taken, otherwise the same proportion of the fee as this order is of the charge.
  let returnKeptCents = 0; let keptBasis: "recorded" | "proportional" | "none" = "none";
  if (p.routing && whole(p.routing.feeCents) > 0) {
    const kept = p.orders.map((o) => (shares.get(o.id) ?? 0) - Math.round(Number(o.seller_payout_amount ?? 0) * 100));
    const recorded = kept.every((c) => Number.isFinite(c) && c >= 0) && kept.reduce((s, c) => s + c, 0) === whole(p.routing.feeCents);
    keptBasis = recorded ? "recorded" : "proportional";
    const full = recorded ? (kept[p.orders.findIndex((o) => o.id === p.orderId)] ?? 0) : Math.floor((whole(p.routing.feeCents) * allocated) / whole(p.chargeCents));
    // A partly refunded order hands back the matching part; never more than is left of the fee, never twice.
    const due = Math.floor((full * (returned + refundCents)) / allocated) - whole(p.routing.feeRefundedForOrderCents);
    returnKeptCents = Math.max(0, Math.min(due, whole(p.routing.feeCents) - whole(p.routing.feeRefundedCents)));
  }
  if (refundCents === 0) return { kind: "already", refundIds: mine.map((r) => r.id), allocatedCents: allocated, returnKeptCents, keptBasis, refundCents: alreadyRequested ? p.requestedCents : 0 };
  const left = whole(p.chargeCents) - whole(p.chargeRefundedCents);
  if (refundCents > left) {
    return { kind: "refused", reason: `${REVIEW}only $${(left / 100).toFixed(2)} of this payment is left at the payment provider but this order's share is $${(refundCents / 100).toFixed(2)}, so nothing was refunded.` };
  }
  return { kind: "refund", refundCents, returnKeptCents, allocatedCents: allocated, keptBasis };
}

export type NoticeOutcome = { fullyRefunded: string[]; partly: { id: string; cents: number }[]; unattributedCents: number; needsReview: boolean };

/** What a provider refund notice means for each order of the payment. Only confirmed refunds count. */
export function reconcileRefundNotice(p: { orders: RefundOrderRow[]; chargeCents: number; chargeRefundedCents: number; chargeFullyRefunded: boolean; refunds: ProviderRefund[] }): NoticeOutcome {
  const ids = p.orders.map((o) => o.id);
  if (p.chargeFullyRefunded || whole(p.chargeRefundedCents) >= whole(p.chargeCents)) return { fullyRefunded: ids, partly: [], unattributedCents: 0, needsReview: false };
  const shares = allocatedShares(p.orders, p.chargeCents);
  if (!shares) return { fullyRefunded: [], partly: [], unattributedCents: whole(p.chargeRefundedCents), needsReview: true };
  const by = refundedByOrder(shares, p.refunds, true);
  const attributed = [...by.values()].reduce((s, c) => s + c, 0);
  const unattributed = Math.max(0, whole(p.chargeRefundedCents) - attributed);
  const fully: string[] = []; const partly: { id: string; cents: number }[] = [];
  for (const id of ids) {
    const got = by.get(id) ?? 0;
    if (got >= (shares.get(id) ?? 0)) fully.push(id); else if (got > 0) partly.push({ id, cents: got });
  }
  const only = ids[0];
  // A refund made outside the app on a single-order payment can only belong to that order.
  if (unattributed > 0 && ids.length === 1 && only) return { fullyRefunded: [], partly: [{ id: only, cents: (by.get(only) ?? 0) + unattributed }], unattributedCents: 0, needsReview: false };
  return { fullyRefunded: fully, partly, unattributedCents: unattributed, needsReview: unattributed > 0 };
}
