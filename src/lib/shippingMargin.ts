// Shipping Margin Revenue rules (Marketplace + Live). Pure and client-safe.
// Mirrors public.order_shipping_position() in release-candidates/shipping-margin-revenue/migration.sql.
// Surplus (buyer shipping − final label cost) belongs to PullBid Live, never to the seller.
// A shortfall is the seller's responsibility unless a reviewer verifies a PullBid Live error; carrier
// adjustments, refunds and cancelled orders wait for review and are never assigned automatically.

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
  /** Part of a shortfall a reviewer verified as PullBid Live's own error. Default 0. */
  platformShareCents?: number;
  /** True once the seller is confirmed responsible (label bought for the package as packed, or a reviewer's decision). */
  sellerAssigned?: boolean;
};

export type ShippingPosition = {
  collectedCents: number; labelCostCents: number; targetCents: number; pendingCents: number;
  shortfallCents: number; platformExpenseCents: number; sellerShortfallCents: number; underReviewCents: number;
};

/** What the earnings ledger should hold for one order right now. */
export function shippingPosition(i: ShippingPositionInput): ShippingPosition {
  const labelCostCents = i.labelNetCostCents.reduce((a, c) => a + c, 0);
  const merchCents = Math.max(i.amountCents - i.shippingCents, 0);
  // Refunds reduce merchandise first; only the part beyond merchandise returns shipping.
  const collectedCents = i.paymentStatus === "paid" ? Math.max(i.shippingCents - Math.max(i.refundedCents - merchCents, 0), 0) : 0;
  const closed = i.orderStatus === "cancelled" || ["refunded", "chargeback", "cancelled", "failed"].includes(i.paymentStatus);
  const tracked = i.division !== null && i.labelNetCostCents.length > 0;
  const raw = collectedCents - labelCostCents;
  const shortfallCents = tracked && (i.shipped || closed) ? Math.max(-raw, 0) : 0;
  const platformExpenseCents = Math.min(Math.max(i.platformShareCents ?? 0, 0), shortfallCents);
  const sellerShortfallCents = i.sellerAssigned ? shortfallCents - platformExpenseCents : 0;
  const underReviewCents = shortfallCents - platformExpenseCents - sellerShortfallCents;
  // The ledger holds the surplus, or minus PullBid Live's verified share. Never the seller's share.
  const targetCents = !tracked ? 0 : i.shipped ? (raw >= 0 ? raw : 0 - platformExpenseCents) : closed ? 0 - platformExpenseCents : 0;
  const pendingCents = tracked && !i.shipped && !closed ? Math.max(raw, 0) : 0;
  return { collectedCents, labelCostCents, targetCents, pendingCents, shortfallCents, platformExpenseCents, sellerShortfallCents, underReviewCents };
}

export type CarrierRate = { objectId: string; provider?: string; service?: string; amount?: string | number; days?: number | null; untracked?: boolean };
export type SellerLabelOption = Omit<CarrierRate, "amount">;

const cents = (v: string | number | undefined) => Math.round(Number(v ?? 0) * 100);

/** PullBid Live picks the label: only the cheapest suitable option may be bought for a seller's order. */
export function labelChoiceAllowed(rateCents: number, cheapestCents: number): boolean {
  return rateCents > 0 && rateCents <= cheapestCents;
}

/** The one label the seller prints: the cheapest suitable option, shown as carrier, service and speed only.
 *  The label price never leaves the server. */
export function sellerLabelOptions(rates: CarrierRate[]): SellerLabelOption[] {
  const priced = rates.filter((r) => cents(r.amount) > 0);
  if (!priced.length) return [];
  const cheapest = priced.reduce((best, r) => (cents(r.amount) < cents(best.amount) ? r : best));
  const { amount: _amount, ...rest } = cheapest;
  return [rest];
}

/** The faster service a buyer paid for at a real checkout. Only a recorded real-payment choice with a named service counts. */
export type BuyerService = { carrier: string; service: string; days: number | null };
export function liveBuyerService(deliveryChoice: unknown): BuyerService | null {
  const c = deliveryChoice as { environment?: unknown; carrier?: unknown; service?: unknown; days?: unknown } | null | undefined;
  if (!c || c.environment !== "live" || typeof c.carrier !== "string" || typeof c.service !== "string" || !c.carrier.trim() || !c.service.trim()) return null;
  return { carrier: c.carrier.trim(), service: c.service.trim(), days: typeof c.days === "number" && c.days > 0 ? c.days : null };
}
const same = (a: unknown, b: string) => String(a ?? "").trim().toLowerCase() === b.toLowerCase();
/**
 * The label for an order whose buyer paid for a faster service: that exact service; if the carrier no longer offers
 * it for this package, the cheapest service that is at least as fast; never a slower one. Null when nothing fits, so
 * the seller is told instead of being handed a slower label.
 */
export function buyerServiceRate<T extends CarrierRate>(rates: T[], chosen: BuyerService): T | null {
  const priced = rates.filter((r) => cents(r.amount) > 0 && !r.untracked);
  const cheapestOf = (list: T[]) => (list.length ? list.reduce((best, r) => (cents(r.amount) < cents(best.amount) ? r : best)) : null);
  const exact = cheapestOf(priced.filter((r) => same(r.provider, chosen.carrier) && same(r.service, chosen.service)));
  if (exact) return exact;
  if (chosen.days == null) return null;
  return cheapestOf(priced.filter((r) => typeof r.days === "number" && r.days > 0 && r.days <= (chosen.days as number)));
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
  sellerShortfallCents: number; underReviewCents: number; shortfallSettledCents: number; shortfallOutstandingCents: number;
};
export type ShippingRevenueReport = {
  /** False until the database change is approved: nothing is being recorded yet. */
  active: boolean;
  collectedCents: number; labelCostCents: number; marginCents: number; expenseCents: number; netCents: number;
  pendingCents: number; onHoldCents: number; availableCents: number;
  /** Seller-responsible shortfalls, amounts waiting for review, amounts already settled, label money still out. */
  sellerShortfallCents: number; underReviewCents: number; shortfallSettledCents: number; shortfallOutstandingCents: number;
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
    sellerShortfallCents: Number(r.seller_shortfall_cents || 0), underReviewCents: Number(r.under_review_cents || 0),
    shortfallSettledCents: Number(r.shortfall_settled_cents || 0), shortfallOutstandingCents: Number(r.shortfall_outstanding_cents || 0),
  }));
  const real = lines.filter((l) => l.environment === "production");
  const sum = (pick: (l: ShippingRevenueLine) => number) => real.reduce((a, l) => a + pick(l), 0);
  return {
    active: true,
    collectedCents: sum((l) => l.collectedCents), labelCostCents: sum((l) => l.labelCostCents),
    marginCents: sum((l) => l.marginCents), expenseCents: sum((l) => l.expenseCents), netCents: sum((l) => l.netCents),
    pendingCents: sum((l) => l.pendingCents), onHoldCents: sum((l) => l.onHoldCents), availableCents: sum((l) => l.availableCents),
    sellerShortfallCents: sum((l) => l.sellerShortfallCents), underReviewCents: sum((l) => l.underReviewCents),
    shortfallSettledCents: sum((l) => l.shortfallSettledCents), shortfallOutstandingCents: sum((l) => l.shortfallOutstandingCents),
    lines,
  };
}

export const inactiveShippingRevenueReport: ShippingRevenueReport = {
  active: false, collectedCents: 0, labelCostCents: 0, marginCents: 0, expenseCents: 0, netCents: 0,
  pendingCents: 0, onHoldCents: 0, availableCents: 0,
  sellerShortfallCents: 0, underReviewCents: 0, shortfallSettledCents: 0, shortfallOutstandingCents: 0, lines: [],
};

export const SHIPPING_DIVISION_LABEL: Record<string, string> = { marketplace: "Marketplace", live: "Live" };
