// Shipping Margin Revenue rules (Marketplace + Live). Pure and client-safe.
// Mirrors public.order_shipping_position() in release-candidates/shipping-margin-revenue/migration.sql.
// Margin = shipping the buyer paid − final label cost. It belongs to PullBid Live, never to the seller.

export type ShippingPositionInput = {
  /** Division of the order; PB Store and PB Bazaar are not tracked. */
  division: "marketplace" | "live" | null;
  amountCents: number;
  shippingCents: number;
  refundedCents: number;
  paymentStatus: string;
  orderStatus: string;
  shipped: boolean;
  /** One entry per app label: purchase cost + carrier adjustments − confirmed carrier refunds. */
  labelNetCostCents: number[];
};

export type ShippingPosition = { collectedCents: number; labelCostCents: number; targetCents: number; pendingCents: number };

/** What the earnings ledger should hold for one order right now. */
export function shippingPosition(i: ShippingPositionInput): ShippingPosition {
  const labelCostCents = i.labelNetCostCents.reduce((a, c) => a + c, 0);
  const merchCents = Math.max(i.amountCents - i.shippingCents, 0);
  // Refunds reduce merchandise first; only the part beyond merchandise returns shipping.
  const collectedCents = i.paymentStatus === "paid" ? Math.max(i.shippingCents - Math.max(i.refundedCents - merchCents, 0), 0) : 0;
  const closed = i.orderStatus === "cancelled" || ["refunded", "chargeback", "cancelled", "failed"].includes(i.paymentStatus);
  const tracked = i.division !== null && i.labelNetCostCents.length > 0;
  const raw = collectedCents - labelCostCents;
  const targetCents = !tracked ? 0 : i.shipped ? raw : closed ? Math.min(raw, 0) : 0;
  const pendingCents = tracked && !i.shipped && !closed ? Math.max(raw, 0) : 0;
  return { collectedCents, labelCostCents, targetCents, pendingCents };
}

export type CarrierRate = { objectId: string; provider?: string; service?: string; amount?: string | number; days?: number | null; untracked?: boolean };
export type SellerLabelOption = Omit<CarrierRate, "amount">;

const cents = (v: string | number | undefined) => Math.round(Number(v ?? 0) * 100);

/** A seller may use any option the buyer's shipping payment covers; when none fit, only the cheapest. */
export function labelChoiceAllowed(rateCents: number, cheapestCents: number, buyerShippingCents: number): boolean {
  return rateCents <= buyerShippingCents || rateCents <= cheapestCents;
}

/** Options shown to a seller: carrier, service and speed only. The label price never leaves the server. */
export function sellerLabelOptions(rates: CarrierRate[], buyerShippingCents: number): SellerLabelOption[] {
  const priced = rates.filter((r) => cents(r.amount) > 0);
  if (!priced.length) return [];
  const cheapest = Math.min(...priced.map((r) => cents(r.amount)));
  return priced
    .filter((r) => labelChoiceAllowed(cents(r.amount), cheapest, buyerShippingCents))
    .map(({ amount: _amount, ...rest }) => rest);
}

/** Test-mode labels cost no real money and must never enter the earnings ledger. */
export function labelEnvironment(shippoKey: string | undefined): "production" | "test" | null {
  if (!shippoKey) return null;
  if (shippoKey.startsWith("shippo_live_")) return "production";
  if (shippoKey.startsWith("shippo_test_")) return "test";
  return null;
}

export type ShippingRevenueLine = {
  division: string; environment: string; labelCount: number; orderCount: number;
  collectedCents: number; labelCostCents: number; marginCents: number; expenseCents: number; netCents: number;
  pendingCents: number; onHoldCents: number; availableCents: number; labelRefundsCents: number; adjustmentsCents: number;
};
export type ShippingRevenueReport = {
  /** False until the database change is approved: nothing is being recorded yet. */
  active: boolean;
  collectedCents: number; labelCostCents: number; marginCents: number; expenseCents: number; netCents: number;
  pendingCents: number; onHoldCents: number; availableCents: number;
  lines: ShippingRevenueLine[];
};

/** Owner report. Headline totals count real money only; test-mode lines stay separate. */
export function buildShippingRevenueReport(rows: any[] | null | undefined): ShippingRevenueReport {
  const lines: ShippingRevenueLine[] = (rows ?? []).map((r) => ({
    division: String(r.division), environment: String(r.environment),
    labelCount: Number(r.label_count || 0), orderCount: Number(r.order_count || 0),
    collectedCents: Number(r.shipping_collected_cents || 0), labelCostCents: Number(r.label_cost_cents || 0),
    marginCents: Number(r.margin_cents || 0), expenseCents: Number(r.expense_cents || 0), netCents: Number(r.net_cents || 0),
    pendingCents: Number(r.pending_cents || 0), onHoldCents: Number(r.on_hold_cents || 0), availableCents: Number(r.available_cents || 0),
    labelRefundsCents: Number(r.label_refunds_cents || 0), adjustmentsCents: Number(r.adjustments_cents || 0),
  }));
  const real = lines.filter((l) => l.environment === "production");
  const sum = (pick: (l: ShippingRevenueLine) => number) => real.reduce((a, l) => a + pick(l), 0);
  return {
    active: true,
    collectedCents: sum((l) => l.collectedCents), labelCostCents: sum((l) => l.labelCostCents),
    marginCents: sum((l) => l.marginCents), expenseCents: sum((l) => l.expenseCents), netCents: sum((l) => l.netCents),
    pendingCents: sum((l) => l.pendingCents), onHoldCents: sum((l) => l.onHoldCents), availableCents: sum((l) => l.availableCents),
    lines,
  };
}

export const inactiveShippingRevenueReport: ShippingRevenueReport = {
  active: false, collectedCents: 0, labelCostCents: 0, marginCents: 0, expenseCents: 0, netCents: 0,
  pendingCents: 0, onHoldCents: 0, availableCents: 0, lines: [],
};

export const SHIPPING_DIVISION_LABEL: Record<string, string> = { marketplace: "Marketplace", live: "Live" };
