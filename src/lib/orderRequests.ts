/**
 * Order requests that need staff: a buyer or seller asked PullBid Live to step in on an order and nobody has decided it yet.
 * Ordinary order activity (a purchase, a shipment still to send, a failed payment, a delivery) is never one of these.
 * The portal count, the badges and the list behind View Now all use this one definition, so they always agree.
 */
export const ORDER_REQUEST_OPEN_STATUS = "escalated" as const;

export type OrderRequestRow = { admin_requested: boolean | null; status: string; resolved_at: string | null };

/** True only while a member's request for staff help is still waiting for a staff decision. */
export function orderRequestOpen(row: OrderRequestRow): boolean {
  return row.admin_requested === true && row.status === ORDER_REQUEST_OPEN_STATUS && !row.resolved_at;
}

export type RequestUrgency = "urgent" | "high" | "normal";
const DAY = 86_400_000;
/** Paid orders waiting a day or more come first; a paid order or a day's wait alone is high; everything else is normal. */
export function requestUrgency(input: { submittedAt: string; paid: boolean }, now: number): RequestUrgency {
  const waited = now - Date.parse(input.submittedAt) >= DAY;
  return input.paid && waited ? "urgent" : input.paid || waited ? "high" : "normal";
}
export const URGENCY_LABEL: Record<RequestUrgency, string> = { urgent: "Urgent", high: "High", normal: "Normal" };
const URGENCY_RANK: Record<RequestUrgency, number> = { urgent: 0, high: 1, normal: 2 };
/** Most urgent first, then the longest wait. */
export function byUrgency<T extends { urgency: RequestUrgency; submittedAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
}

/** Staff cases opened by the hourly shipping step: one per order, kind and ship-by time. */
export type OrderExceptionKind = "overdue_shipment" | "cancelled_refund_due";
export const EXCEPTION_REASON: Record<OrderExceptionKind, string> = {
  overdue_shipment: "Ship-by time passed and the order has not shipped",
  cancelled_refund_due: "Cancelled after payment and the buyer has not been refunded",
};
export const EXCEPTION_RESOLUTION: Record<string, string> = {
  shipped: "Closed: the order shipped", cancelled: "Closed: the order was cancelled", deadline_changed: "Closed: the ship-by time was moved",
  local_pickup: "Closed: Local Pickup order", refunded: "Closed: the buyer was refunded", reinstated: "Closed: the order is no longer cancelled", staff_resolved: "Resolved by staff",
};
/** Three days past the ship-by time is urgent (the order is about to be cancelled), one day is high; a buyer waiting for a refund is high, urgent after a day. */
export function exceptionUrgency(input: { kind: OrderExceptionKind; dueAt: string; openedAt: string }, now: number): RequestUrgency {
  if (input.kind === "cancelled_refund_due") return now - Date.parse(input.openedAt) >= DAY ? "urgent" : "high";
  const late = now - Date.parse(input.dueAt);
  return late >= 3 * DAY ? "urgent" : late >= DAY ? "high" : "normal";
}
/** A read failed because the queue's table is not in the database yet (its change is waiting for approval). */
export function sourceMissing(result: { status?: number; error?: { code?: string } | null }): boolean {
  return result.status === 404 || result.error?.code === "PGRST205" || result.error?.code === "42P01";
}

export type StaffDecision = "approve" | "deny" | "resolve";
/**
 * What approving an escalated request does to the order. An order still waiting to be sent is cancelled (its refund goes
 * first); one already sent or delivered keeps its status and is refunded. Denying or only resolving never moves money.
 */
export function staffRefundStep(decision: StaffDecision, order: { paid: boolean; status: string | null }): "cancel" | "refund" | "none" {
  if (decision !== "approve") return "none";
  return order.paid && (order.status === "shipped" || order.status === "delivered") ? "refund" : "cancel";
}
