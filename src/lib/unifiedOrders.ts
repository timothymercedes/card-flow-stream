// My Purchases & Orders: one list over records that stay where they are. Marketplace, Live, PB Store and Local
// Pickup purchases are rows of the orders table; PB Bazaar orders and PB Trade exchanges keep their own records,
// rules and detail pages. This file only decides, for the list, which division an entry came from, which status
// group it belongs to and whether it matches the buyer's filters. Pure and client-safe; it never writes anything.
import { orderInTab, orderMatchesSearch, orderSource, type OrderListRow } from "./orderList";

export const PURCHASE_DIVISIONS = ["all", "marketplace", "live", "pb_store", "bazaar", "trade", "pickup"] as const;
export type PurchaseDivision = (typeof PURCHASE_DIVISIONS)[number];
export const PURCHASE_DIVISION_LABEL: Record<PurchaseDivision, string> = { all: "All Orders", marketplace: "Marketplace", live: "Live Auctions", pb_store: "PB Store", bazaar: "PB Bazaar", trade: "PB Trade", pickup: "Local Pickup" };
/** Older links used src=<source>; every former source is still a division. */
export const asPurchaseDivision = (v: unknown): PurchaseDivision => v === "pb_hub" ? "pb_store" : (PURCHASE_DIVISIONS as readonly unknown[]).includes(v) ? (v as PurchaseDivision) : "all";

export const PURCHASE_TABS = ["all", "payment", "awaiting", "processing", "shipped", "ready_pickup", "delivered", "cancelled", "refunded"] as const;
export type PurchaseTab = (typeof PURCHASE_TABS)[number];
export const PURCHASE_TAB_LABEL: Record<PurchaseTab, string> = { all: "All", payment: "Payment Required", awaiting: "Awaiting payment", processing: "Processing", shipped: "Shipped", ready_pickup: "Ready for Pickup", delivered: "Delivered", cancelled: "Cancelled", refunded: "Refunded" };
export const asPurchaseTab = (v: unknown): PurchaseTab => (PURCHASE_TABS as readonly unknown[]).includes(v) ? (v as PurchaseTab) : "all";

export const PURCHASE_DATES = ["any", "30d", "90d", "year", "older"] as const;
export type PurchaseDate = (typeof PURCHASE_DATES)[number];
export const PURCHASE_DATE_LABEL: Record<PurchaseDate, string> = { any: "Any date", "30d": "Last 30 days", "90d": "Last 90 days", year: "This year", older: "Before this year" };
export const asPurchaseDate = (v: unknown): PurchaseDate => (PURCHASE_DATES as readonly unknown[]).includes(v) ? (v as PurchaseDate) : "any";
const DAY_MS = 86_400_000;
/** The purchase date is the payment time when there is one, else when the order was placed. An entry without a date matches only "Any date". */
export function purchaseInDate(iso: string | null | undefined, range: PurchaseDate, nowMs: number): boolean {
  if (range === "any") return true;
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return false;
  if (range === "30d") return at >= nowMs - 30 * DAY_MS;
  if (range === "90d") return at >= nowMs - 90 * DAY_MS;
  const yearStart = Date.UTC(new Date(nowMs).getUTCFullYear(), 0, 1);
  return range === "year" ? at >= yearStart : at < yearStart;
}

// ---- Orders table (Marketplace, Live Auctions, PB Store, Local Pickup) ----------------------------------------
/** A Local Pickup purchase is listed under Local Pickup, whichever seller listing it came from. */
export function orderDivision(o: OrderListRow, pickup: boolean): Exclude<PurchaseDivision, "all" | "bazaar" | "trade" | "pb_hub"> {
  return pickup ? "pickup" : orderSource(o);
}
export function orderInPurchaseTab(o: OrderListRow, tab: PurchaseTab, pickup: boolean): boolean {
  if (tab === "processing") return orderInTab(o, "to_ship", pickup);
  if (tab === "ready_pickup") return pickup && o.payment_status === "paid" && o.status !== "delivered" && o.status !== "completed" && orderInTab(o, "pickup", true) && !orderInTab(o, "cancelled") && !orderInTab(o, "refunded");
  // Shipped means on its way: a pickup has no shipment.
  if (tab === "shipped") return !pickup && orderInTab(o, "shipped");
  return orderInTab(o, tab, pickup);
}

// ---- PB Bazaar (its own order records and supplier fulfillment) -----------------------------------------------
export type BazaarPurchaseRow = { id: string; order_number: string; status: string; environment: string; total_cents: number; created_at: string; paid_at: string | null;
  bazaar_order_items: { title: string; quantity: number; image_url: string | null }[];
  bazaar_order_shipments: { carrier: string | null; tracking_number: string | null; shipped_at: string | null; delivered_at: string | null } | { carrier: string | null; tracking_number: string | null; shipped_at: string | null; delivered_at: string | null }[] | null;
  bazaar_order_refunds: { state: string; amount_cents: number }[] | null;
  bazaar_stores: { name: string | null } | null };
export const bazaarRefundedCents = (o: Pick<BazaarPurchaseRow, "bazaar_order_refunds">) => (o.bazaar_order_refunds ?? []).filter((r) => r.state === "confirmed").reduce((a, r) => a + r.amount_cents, 0);
export const bazaarShipment = (o: Pick<BazaarPurchaseRow, "bazaar_order_shipments">) => Array.isArray(o.bazaar_order_shipments) ? o.bazaar_order_shipments[0] ?? null : o.bazaar_order_shipments ?? null;
/** The group a PB Bazaar order sits in, read from its own status and its confirmed refunds. */
export function bazaarTab(o: Pick<BazaarPurchaseRow, "status" | "total_cents" | "bazaar_order_refunds">): Exclude<PurchaseTab, "all" | "payment" | "ready_pickup"> {
  // Only a refund the payment provider confirmed for the whole order moves it to Refunded.
  if (o.total_cents > 0 && bazaarRefundedCents(o) >= o.total_cents) return "refunded";
  switch (o.status) {
    case "pending_payment": case "payment_failed": return "awaiting";
    case "shipped": return "shipped";
    case "delivered": return "delivered";
    case "canceled": case "expired": return "cancelled";
    default: return "processing"; // paid: waiting for fulfillment approval, under review, or approved for the supplier
  }
}
export const bazaarPaid = (status: string) => !["pending_payment", "payment_failed", "expired"].includes(status);
/** PB Bazaar takes payments in the payment provider's test mode until the Owner opens it for real sales. */
export const isTestPurchase = (o: { environment?: string | null }) => o.environment === "sandbox";

// ---- PB Trade (an exchange, never a money sale) ---------------------------------------------------------------
/** A trade still being negotiated is not an order yet: it is listed under All only. */
export function tradeTab(status: string): Exclude<PurchaseTab, "all" | "payment" | "awaiting" | "ready_pickup" | "refunded"> | null {
  if (status === "accepted") return "processing";
  if (status === "shipped") return "shipped";
  if (status === "completed") return "delivered";
  if (status === "declined" || status === "cancelled" || status === "expired") return "cancelled";
  return null;
}

// ---- One entry of the list ------------------------------------------------------------------------------------
export type Purchase<O extends OrderListRow = OrderListRow, B = unknown, T = unknown> =
  | { kind: "order"; key: string; division: PurchaseDivision; at: string | null; amount: number; order: O; pickup: boolean }
  | { kind: "bazaar"; key: string; division: "bazaar"; at: string | null; amount: number; bazaar: B; tab: PurchaseTab; search: string[] }
  | { kind: "trade"; key: string; division: "trade"; at: string | null; amount: number; trade: T; tab: PurchaseTab | null; search: string[] };

export function purchaseInTab(p: Purchase, tab: PurchaseTab): boolean {
  if (tab === "all") return true;
  return p.kind === "order" ? orderInPurchaseTab(p.order, tab, p.pickup) : p.tab === tab;
}
/**
 * Which purchases a section holds. "My Orders" holds every purchase in every state, so its All count is the whole
 * list under the same division, date and search; the narrower sections hold only their own purchases.
 */
export function purchaseInSection(p: Purchase, section: string, endedUnpaidWin = false): boolean {
  const terminal = purchaseInTab(p, "delivered") || purchaseInTab(p, "cancelled") || purchaseInTab(p, "refunded") || endedUnpaidWin;
  if (section === "history") return terminal;
  if (section === "payment") return !terminal && (purchaseInTab(p, "awaiting") || purchaseInTab(p, "payment"));
  if (section === "tracking") return !terminal && purchaseInTab(p, "shipped");
  if (section === "pickup") return !terminal && p.division === "pickup";
  return true;
}
export function visiblePurchases<P extends Purchase>(rows: P[], section: string, tab: PurchaseTab, ended: (p: P) => boolean = () => false): P[] {
  // All and every status are counted from the same rows, so All is never smaller than a status beside it.
  return rows.filter(p => purchaseInSection(p, section, ended(p)) && (tab === "all" || purchaseInTab(p, tab)));
}
export function purchaseMatches(p: Purchase, f: { division: PurchaseDivision; tab: PurchaseTab; date: PurchaseDate; query: string; nowMs: number }, extra: (string | null | undefined)[] = []): boolean {
  if (f.division !== "all" && p.division !== f.division) return false;
  if (!purchaseInTab(p, f.tab) || !purchaseInDate(p.at, f.date, f.nowMs)) return false;
  if (p.kind === "order") return orderMatchesSearch(p.order, f.query, extra);
  return orderMatchesSearch({}, f.query, p.search);
}
/** Newest first by default; a trade has no price, so price sorting keeps trades last. */
export function sortPurchases<P extends Purchase>(rows: P[], sort: "newest" | "oldest" | "price_high" | "price_low"): P[] {
  const time = (p: P) => (p.at ? Date.parse(p.at) || 0 : 0);
  const priced = (p: P) => p.kind !== "trade";
  return [...rows].sort((a, b) => {
    if (sort === "newest") return time(b) - time(a);
    if (sort === "oldest") return time(a) - time(b);
    if (priced(a) !== priced(b)) return priced(a) ? -1 : 1;
    return (sort === "price_high" ? b.amount - a.amount : a.amount - b.amount) || time(b) - time(a);
  });
}
