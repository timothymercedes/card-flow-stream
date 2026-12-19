// Shipping funds reconciliation for the Owner. Pure and client-safe.
// Shipping money is its own thing: never merchandise revenue, commission, seller earnings, processing fees or tax.
// Money with no postage bought against it is "unassigned": it is not profit and not earnings until the Owner decides.
export type FundsOrder = {
  id: string; order_number?: string | null; title?: string | null; seller_id?: string | null; stream_id?: string | null; company_retail?: boolean | null;
  status?: string | null; payment_status?: string | null; paid_at?: string | null; shipped_at?: string | null;
  shipping_amount?: number | string | null; label_cost_cents?: number | null; label_purchased_at?: string | null; label_refund_status?: string | null;
  envelope_mailed_at?: string | null; carrier?: string | null; tracking_number?: string | null;
};
export type FundsState = "awaiting_fulfillment" | "postage_purchased" | "no_postage_purchased" | "refunded_or_cancelled";
export const FUNDS_STATE_LABEL: Record<FundsState, string> = {
  awaiting_fulfillment: "Awaiting fulfillment", postage_purchased: "Postage purchased", no_postage_purchased: "Shipped with no postage purchased", refunded_or_cancelled: "Refunded or cancelled",
};
export type FundsLine = { orderId: string; orderNumber: string | null; title: string | null; sellerId: string | null; state: FundsState; buyerPaidCents: number; postageCents: number; overCents: number; underCents: number; unassignedCents: number; sellerFundedCents: number; note: string };

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;
export function shippingFundsLine(o: FundsOrder): FundsLine {
  const buyerPaidCents = cents(o.shipping_amount);
  const labelRefunded = /refund|void/i.test(o.label_refund_status ?? "") && !/pending|requested/i.test(o.label_refund_status ?? "");
  const postageCents = o.label_purchased_at && !labelRefunded ? Math.max(0, Math.round(Number(o.label_cost_cents ?? 0))) : 0;
  const base = { orderId: o.id, orderNumber: o.order_number ?? null, title: o.title ?? null, sellerId: o.seller_id ?? null, buyerPaidCents, postageCents };
  const closed = o.payment_status === "refunded" || o.status === "cancelled" || o.status === "refunded";
  if (closed) return { ...base, state: "refunded_or_cancelled", overCents: 0, underCents: 0, unassignedCents: 0, sellerFundedCents: 0, note: postageCents > 0 ? "Postage was bought before this order closed; review the label refund." : "Closed. Check the buyer's refund covers shipping." };
  if (postageCents > 0) {
    const diff = buyerPaidCents - postageCents;
    return { ...base, state: "postage_purchased", overCents: Math.max(0, diff), underCents: Math.max(0, -diff), unassignedCents: 0, sellerFundedCents: buyerPaidCents === 0 ? postageCents : 0,
      note: buyerPaidCents === 0 ? "Seller-funded shipping: the seller owes the postage." : diff > 0 ? "Buyer paid more than the postage." : diff < 0 ? "Buyer paid less than the postage: seller shortfall, subject to review." : "Buyer payment equals the postage." };
  }
  const left = o.status === "shipped" || o.status === "delivered" || !!o.envelope_mailed_at;
  if (left) return { ...base, state: "no_postage_purchased", overCents: 0, underCents: 0, unassignedCents: buyerPaidCents, sellerFundedCents: 0, note: o.envelope_mailed_at || /untracked/i.test(o.carrier ?? "") ? "Letter envelope mailed with the seller's own stamp. No postage was bought; the buyer's payment is unassigned." : "Shipped with the seller's own label. No postage was bought here; the buyer's payment is unassigned." };
  return { ...base, state: "awaiting_fulfillment", overCents: 0, underCents: 0, unassignedCents: 0, sellerFundedCents: 0, note: "Paid, not shipped yet. Shipping money is held for this order's postage." };
}
export function shippingFundsTotals(lines: readonly FundsLine[]) {
  const sum = (pick: (l: FundsLine) => number) => lines.reduce((a, l) => a + pick(l), 0);
  const open = lines.filter((l) => l.state !== "refunded_or_cancelled");
  return {
    buyerPaidCents: open.reduce((a, l) => a + l.buyerPaidCents, 0), postageCents: sum((l) => l.postageCents),
    awaitingCents: sum((l) => (l.state === "awaiting_fulfillment" ? l.buyerPaidCents : 0)), unassignedCents: sum((l) => l.unassignedCents),
    overCents: sum((l) => l.overCents), underCents: sum((l) => l.underCents), sellerFundedCents: sum((l) => l.sellerFundedCents),
    refundedOrCancelled: lines.length - open.length,
  };
}
/** Every open order's shipping money sits in exactly one place: postage, an overpayment, awaiting or unassigned. */
export function fundsBalanced(lines: readonly FundsLine[]): boolean {
  const t = shippingFundsTotals(lines);
  const postageFromBuyers = lines.reduce((a, l) => a + (l.state === "postage_purchased" ? Math.min(l.buyerPaidCents, l.postageCents) : 0), 0);
  return t.buyerPaidCents === postageFromBuyers + t.overCents + t.awaitingCents + t.unassignedCents;
}
