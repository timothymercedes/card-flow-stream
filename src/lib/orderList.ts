// Shared rules for order lists (My Orders, Seller Hub): which tab an order belongs to, text search and sorting.
// Pure and client-safe; the rows themselves are always read under the member's own database permissions.
export const ORDER_TABS = ["all", "awaiting", "to_ship", "shipped", "delivered", "pickup", "cancelled", "refunded"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
export const ORDER_TAB_LABEL: Record<OrderTab, string> = { all: "All", awaiting: "Awaiting payment", to_ship: "To ship", shipped: "Shipped", delivered: "Delivered", pickup: "Pickup", cancelled: "Cancelled", refunded: "Refunded" };
export const ORDER_SORTS = ["newest", "oldest", "price_high", "price_low"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];
export const ORDER_SORT_LABEL: Record<OrderSort, string> = { newest: "Newest first", oldest: "Oldest first", price_high: "Price: high to low", price_low: "Price: low to high" };

export type OrderListRow = { id?: string | null; title?: string | null; order_number?: string | null; tracking_number?: string | null; status?: string | null; payment_status?: string | null; amount?: number | string | null; created_at?: string | null; sku?: string | null };

const isCancelled = (o: OrderListRow) => o.status === "cancelled" || o.status === "canceled";
const isRefunded = (o: OrderListRow) => o.payment_status === "refunded" || o.status === "refunded";

/** One order can sit in a status tab and, when it is a Local Pickup, in the Pickup tab. Refunded and cancelled orders leave the active tabs. */
export function orderInTab(o: OrderListRow, tab: OrderTab, pickup = false): boolean {
  if (tab === "all") return true;
  if (tab === "refunded") return isRefunded(o);
  if (tab === "cancelled") return isCancelled(o) && !isRefunded(o);
  if (tab === "pickup") return pickup;
  if (isCancelled(o) || isRefunded(o)) return false;
  const pay = o.payment_status || "awaiting_payment";
  if (tab === "awaiting") return pay === "awaiting_payment";
  if (tab === "to_ship") return pay === "paid" && !pickup && (o.status === "pending" || o.status === "paid" || o.status === "processing" || !o.status);
  return o.status === tab;
}

export function orderMatchesSearch(o: OrderListRow, query: string, extra: (string | null | undefined)[] = []): boolean {
  const q = query.trim().toLowerCase().replace(/^[@#]/, "");
  if (!q) return true;
  return [o.title, o.order_number, o.tracking_number, o.sku, o.id, ...extra].some((v) => !!v && String(v).toLowerCase().includes(q));
}

export function sortOrders<T extends OrderListRow>(rows: T[], sort: OrderSort): T[] {
  const time = (o: T) => (o.created_at ? Date.parse(o.created_at) || 0 : 0), price = (o: T) => Number(o.amount ?? 0) || 0;
  const by: Record<OrderSort, (a: T, b: T) => number> = {
    newest: (a, b) => time(b) - time(a), oldest: (a, b) => time(a) - time(b),
    price_high: (a, b) => price(b) - price(a) || time(b) - time(a), price_low: (a, b) => price(a) - price(b) || time(b) - time(a),
  };
  return [...rows].sort(by[sort]);
}

export const asOrderTab = (v: unknown, allowed: readonly OrderTab[] = ORDER_TABS): OrderTab => (allowed as readonly unknown[]).includes(v) ? (v as OrderTab) : "all";
export const asOrderSort = (v: unknown): OrderSort => (ORDER_SORTS as readonly unknown[]).includes(v) ? (v as OrderSort) : "newest";
