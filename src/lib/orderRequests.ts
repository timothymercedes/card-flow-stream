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
