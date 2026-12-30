/**
 * Delivered-order returns are not cancellations. A buyer asks within three days of the first recorded delivery,
 * the seller decides, and only an escalation brings Owner/Admin in. Return postage is always withheld from the
 * buyer's refund, and that refund is due when the carrier confirms delivery back to the seller.
 * This module has no database, payment or carrier side effects; the reviewed database and server steps enforce it.
 */
export const RETURN_REQUEST_WINDOW_DAYS = 3;
export const RETURN_POSTAGE_PAYER = "buyer" as const;
const DAY_MS = 86_400_000;

export type ReturnOrder = {
  status?: string | null;
  payment_status?: string | null;
  shipping_status?: string | null;
  carrier_delivered_at?: string | null;
  delivered_at?: string | null;
  buyer_received_at?: string | null;
};

export type OrderReturnStatus = "requested" | "approved" | "declined" | "label_ready" | "in_transit" | "delivered" | "refund_pending" | "refunded" | "cancelled";
export const ORDER_RETURN_OPEN_STATUSES: readonly OrderReturnStatus[] = ["requested", "approved", "label_ready", "in_transit", "delivered", "refund_pending"];

/** The first genuine delivery starts the window; a later status update cannot extend it. */
export function returnDeliveryTime(order: ReturnOrder): number | null {
  const times = [order.carrier_delivered_at, order.delivered_at, order.buyer_received_at]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .map((v) => Date.parse(v))
    .filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

export function returnRequestDeadline(order: ReturnOrder): string | null {
  const delivered = returnDeliveryTime(order);
  return delivered == null ? null : new Date(delivered + RETURN_REQUEST_WINDOW_DAYS * DAY_MS).toISOString();
}

/** Why this order cannot start a return now, or null when it can. */
export function returnRequestProblem(order: ReturnOrder, now = Date.now()): string | null {
  if (order.payment_status !== "paid") return "Only a paid order can be returned.";
  if (order.status === "cancelled" || order.status === "refunded") return "This order is already closed.";
  const delivered = returnDeliveryTime(order);
  if (delivered == null) return "Delivery has not been confirmed yet.";
  if (!["delivered", "completed"].includes(order.status ?? "") && order.shipping_status !== "delivered") return "This order has not been delivered.";
  if (now > delivered + RETURN_REQUEST_WINDOW_DAYS * DAY_MS) return "The 3-day return window has closed.";
  return null;
}

/** The reason never changes who pays: wrong, damaged and change-of-mind returns all withhold postage from the buyer. */
export function returnPostagePayer(_input: { sellerAtFault: boolean }): typeof RETURN_POSTAGE_PAYER {
  return RETURN_POSTAGE_PAYER;
}

/** Buyer refund before the return label, minus that label. Integer cents only; never a negative refund. */
export function returnRefundTargetCents(input: { chargedCents: number; postageCents: number }): number {
  const { chargedCents, postageCents } = input;
  if (!Number.isSafeInteger(chargedCents) || chargedCents <= 0) throw new Error("The order's charged total must be whole cents.");
  if (!Number.isSafeInteger(postageCents) || postageCents < 0) throw new Error("Return postage must be whole cents.");
  if (postageCents > chargedCents) throw new Error("Return postage is greater than the order's charged total. Staff review is required before a label is bought.");
  return chargedCents - postageCents;
}

/** A carrier-confirmed return delivery is the only automatic refund trigger. */
export function returnRefundDue(row: { status: OrderReturnStatus; return_delivered_at?: string | null; refund_id?: string | null }): boolean {
  return row.status === "delivered" && !!row.return_delivered_at && Number.isFinite(Date.parse(row.return_delivered_at)) && !row.refund_id;
}

export function orderReturnOpen(status: OrderReturnStatus): boolean {
  return ORDER_RETURN_OPEN_STATUSES.includes(status);
}

/** The buyer's recorded charge excluding the original outbound shipping. No new fee or tax is invented here. */
export function returnChargeCents(order: { amount?: number | string | null; shipping_amount?: number | string | null; tax_cents?: number | null; final_charged_total_cents?: number | null }): number {
  const shipping = Math.max(0, Math.round(Number(order.shipping_amount ?? 0) * 100));
  const recordedTotal = Math.round(Number(order.final_charged_total_cents ?? 0));
  const total = recordedTotal > 0 ? recordedTotal : Math.round(Number(order.amount ?? 0) * 100) + Math.max(0, Math.round(Number(order.tax_cents ?? 0)));
  return Math.max(0, total - shipping);
}

/** The commission attached to the returned portion, rounded down; the return label is not commissionable. */
export function returnCommissionCents(input: { commissionCents: number; refundCents: number; chargeCents: number }): number {
  const commission = Math.max(0, Math.round(input.commissionCents));
  if (!Number.isSafeInteger(input.refundCents) || input.refundCents < 0 || !Number.isSafeInteger(input.chargeCents) || input.chargeCents <= 0) throw new Error("Return charge must be whole cents.");
  return Math.min(commission, Math.floor((commission * input.refundCents) / input.chargeCents));
}
