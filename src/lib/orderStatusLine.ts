/**
 * One plain status per order (pure). An order keeps two records, where it is in fulfilment and where its
 * payment is, and older orders can hold a pair that reads as a contradiction side by side (cancelled and
 * paid, pending and failed). The outcome that ended the order always wins, so each order shows one answer.
 */
export type OrderStatusLine = { label: string; tone: "ok" | "wait" | "bad" | "muted" };

export function orderStatusLine(o: { status?: string | null; payment_status?: string | null }, viewer: "buyer" | "seller" = "buyer", pickup = false): OrderStatusLine {
  const pay = o.payment_status || "awaiting_payment", st = o.status || "pending";
  if (pay === "refunded") return { label: "Refunded", tone: "muted" };
  if (pay === "chargeback") return { label: "Chargeback", tone: "bad" };
  if (st === "cancelled" || pay === "cancelled") return { label: "Cancelled", tone: "muted" };
  if (pay === "failed") return { label: "Payment failed", tone: "bad" };
  if (pay === "resolved") return { label: "Resolved", tone: "ok" };
  if (pay === "processing") return { label: "Payment processing", tone: "wait" };
  if (pay !== "paid") return { label: "Awaiting payment", tone: "wait" };
  if (pickup) return st === "delivered" || st === "completed" ? { label: "Picked up", tone: "ok" } : { label: "Paid — Local Pickup", tone: "ok" };
  if (st === "delivered") return { label: "Delivered", tone: "ok" };
  if (st === "shipped") return { label: "Shipped", tone: "ok" };
  return { label: viewer === "seller" ? "Paid — needs shipping" : "Paid — preparing to ship", tone: "ok" };
}
