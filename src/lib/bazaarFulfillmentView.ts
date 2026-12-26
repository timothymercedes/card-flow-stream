// What the Owner's fulfillment dashboard shows, read from the database's own answer. Money that cannot be read is
// null (shown as a dash), never zero.

export type FulfillmentSupplier = { id: string; name: string; kind: string; autoOrder: boolean; autoPay: boolean;
  check: { canOrder: boolean; canPay: boolean; balanceCents: number | null; detail: string; checkedAt: string; fresh: boolean } | null };
export type FulfillmentException = { id: number; orderId: string; orderNumber: string; code: string; detail: string; createdAt: string; canRetry: boolean };
export type FulfillmentOrder = { id: string; orderNumber: string; supplier: string; stage: string; heldReason: string | null; quotedCostCents: number; chargeCents: number | null;
  revenueCents: number; carrier: string | null; trackingNumber: string | null; attempts: number; lastError: string | null; createdAt: string };
export type FulfillmentView = { applied: false; reason: "not_ready" | "owner_only" } | {
  applied: true;
  control: { autoEnabled: boolean; paused: boolean; perOrderLimitCents: number; dailyLimitCents: number; maxCostIncreaseBps: number; maxCostIncreaseCents: number; minProfitCents: number; minProfitBps: number };
  suppliers: FulfillmentSupplier[];
  money: { paidOrders: number; revenueCents: number; taxCents: number; refundedCents: number; supplierPaidCents: number; supplierReservedCents: number; spent24hCents: number; automaticRevenueCents: number };
  stages: Record<string, number>; waitingManual: number; exceptions: FulfillmentException[]; orders: FulfillmentOrder[];
};

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(rec) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0) || 0);
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : num(v));
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);

export function fulfillmentView(data: unknown): FulfillmentView {
  const r = rec(data), c = rec(r["control"]), m = rec(r["money"]);
  return {
    applied: true,
    control: { autoEnabled: c["auto_enabled"] === true, paused: c["paused"] === true, perOrderLimitCents: num(c["per_order_limit_cents"]), dailyLimitCents: num(c["daily_limit_cents"]), maxCostIncreaseBps: num(c["max_cost_increase_bps"]), minProfitCents: num(c["min_profit_cents"]), maxCostIncreaseCents: num(c["max_cost_increase_cents"]), minProfitBps: num(c["min_profit_bps"]) },
    suppliers: list(r["suppliers"]).map((s) => {
      const k = s["check"] ? rec(s["check"]) : null;
      return { id: str(s["id"]), name: str(s["name"]), kind: str(s["kind"]), autoOrder: s["auto_order"] === true, autoPay: s["auto_pay"] === true,
        check: k ? { canOrder: k["can_order"] === true, canPay: k["can_pay"] === true, balanceCents: numOrNull(k["balance_cents"]), detail: str(k["detail"]), checkedAt: str(k["checked_at"]), fresh: k["fresh"] === true } : null };
    }),
    money: { paidOrders: num(m["paid_orders"]), revenueCents: num(m["revenue_cents"]), taxCents: num(m["tax_cents"]), refundedCents: num(m["refunded_cents"]), supplierPaidCents: num(m["supplier_paid_cents"]),
      supplierReservedCents: num(m["supplier_reserved_cents"]), spent24hCents: num(m["spent_24h_cents"]), automaticRevenueCents: num(m["automatic_revenue_cents"]) },
    stages: Object.fromEntries(Object.entries(rec(r["stages"])).map(([k, v]) => [k, num(v)])),
    waitingManual: num(r["waiting_manual"]),
    exceptions: list(r["exceptions"]).map((e) => ({ id: num(e["id"]), orderId: str(e["order_id"]), orderNumber: str(e["order_number"]), code: str(e["code"]), detail: str(e["detail"]), createdAt: str(e["created_at"]), canRetry: !!e["supplier_order_id"] })),
    orders: list(r["orders"]).map((o) => ({ id: str(o["id"]), orderNumber: str(o["order_number"]), supplier: str(o["supplier"]), stage: str(o["stage"]), heldReason: strOrNull(o["held_reason"]), quotedCostCents: num(o["quoted_cost_cents"]),
      chargeCents: numOrNull(o["charge_cents"]), revenueCents: num(o["revenue_cents"]), carrier: strOrNull(o["carrier"]), trackingNumber: strOrNull(o["tracking_number"]), attempts: num(o["attempts"]), lastError: strOrNull(o["last_error"]), createdAt: str(o["created_at"]) })),
  };
}

/**
 * Profit margin on the orders the automation has paid a supplier for: what those customers paid for goods and
 * shipping (never sales tax, which is not earnings) less what the suppliers were paid. Card processing is not
 * deducted here. Null when nothing has been paid yet, so the screen shows a dash rather than 0%.
 */
export function automaticMargin(m: { automaticRevenueCents: number; supplierPaidCents: number }): { profitCents: number; marginPct: number } | null {
  if (m.automaticRevenueCents <= 0 || m.supplierPaidCents <= 0) return null;
  const profitCents = m.automaticRevenueCents - m.supplierPaidCents;
  return { profitCents, marginPct: Math.round((profitCents * 1000) / m.automaticRevenueCents) / 10 };
}

export const STAGE_LABEL: Record<string, string> = {
  claimed: "Being ordered", placed: "Ordered, not yet paid", payment_ready: "Payment in progress", paid: "Paid, waiting to ship",
  shipped: "Shipped", delivered: "Delivered", canceled: "Cancelled", held: "Needs a person",
};
