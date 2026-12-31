// Shared rules for order lists (My Orders, Seller Hub): which tab an order belongs to, text search and sorting.
// Pure and client-safe; the rows themselves are always read under the member's own database permissions.
export const ORDER_TABS = ["all", "payment", "awaiting", "to_ship", "shipped", "delivered", "pickup", "cancelled", "refunded"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
export const ORDER_TAB_LABEL: Record<OrderTab, string> = { all: "All", payment: "Payment Required", awaiting: "Awaiting payment", to_ship: "To ship", shipped: "Shipped", delivered: "Delivered", pickup: "Pickup", cancelled: "Cancelled", refunded: "Refunded" };
export const ORDER_SORTS = ["newest", "oldest", "price_high", "price_low"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];
export const ORDER_SORT_LABEL: Record<OrderSort, string> = { newest: "Newest first", oldest: "Oldest first", price_high: "Price: high to low", price_low: "Price: low to high" };

export type OrderListRow = { stream_id?: string | null; company_retail?: boolean | null; paid_at?: string | null; shipped_at?: string | null; delivered_at?: string | null; carrier_delivered_at?: string | null; first_scan_at?: string | null; packed_at?: string | null; label_purchased_at?: string | null; shipping_status?: string | null; label_url?: string | null; envelope_mailed_at?: string | null; carrier?: string | null; shipment_verified_at?: string | null; buyer_received_at?: string | null; payout_paid_at?: string | null; id?: string | null; title?: string | null; order_number?: string | null; tracking_number?: string | null; status?: string | null; payment_status?: string | null; amount?: number | string | null; created_at?: string | null; sku?: string | null };

const isCancelled = (o: OrderListRow) => o.status === "cancelled" || o.status === "canceled";
const isRefunded = (o: OrderListRow) => o.payment_status === "refunded" || o.status === "refunded";

/** A live auction win whose payment has not gone through yet (waiting or failed), still open. */
export function isUnpaidWin(o: OrderListRow): boolean {
  if (!o.stream_id || isCancelled(o) || isRefunded(o)) return false;
  const pay = o.payment_status || "awaiting_payment";
  return pay === "awaiting_payment" || pay === "failed";
}

// ---- Where an order came from ---------------------------------------------------------------------------------
export const ORDER_SOURCES = ["all", "marketplace", "live", "pb_store", "bazaar", "trade"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];
export const ORDER_SOURCE_LABEL: Record<OrderSource, string> = { all: "All sources", marketplace: "Marketplace", live: "Live Auctions", pb_store: "PB Store", bazaar: "PB Bazaar", trade: "PB Trade" };
export const asOrderSource = (v: unknown, allowed: readonly OrderSource[] = ORDER_SOURCES): OrderSource => (allowed as readonly unknown[]).includes(v) ? (v as OrderSource) : "all";
/** Marketplace, Live and PB Store orders share one table; PB Bazaar orders and PB Trade exchanges keep their own records. */
export function orderSource(o: OrderListRow): Exclude<OrderSource, "all" | "bazaar" | "trade"> {
  return o.company_retail ? "pb_store" : o.stream_id ? "live" : "marketplace";
}
export const orderFromSource = (o: OrderListRow, source: OrderSource) => source === "all" || orderSource(o) === source;

// ---- Progress from payment to delivery ------------------------------------------------------------------------
export type ProgressStep = { key: string; label: string; state: "done" | "current" | "todo"; at?: string | null };
/** An order mailed in a letter envelope with a stamp: no label, no tracking number, no carrier scans. */
export function isUntrackedEnvelope(o: OrderListRow): boolean {
  return !!o.envelope_mailed_at || /untracked/i.test(o.carrier ?? "");
}
/** Only the buyer's untracked receipt flow can confirm arrival; tracked delivery is the carrier's responsibility. */
export function canConfirmUntrackedReceipt(o: OrderListRow, pickup = false): boolean {
  return !pickup && o.payment_status === "paid" && o.status === "shipped" && !!o.envelope_mailed_at && !o.buyer_received_at && !o.tracking_number;
}
/**
 * The stages a buyer or seller reads for one order, each proven by its own record:
 * payment, preparation, postage or label, handover (the carrier's first scan for tracked shipments, the seller's
 * own confirmation for an untracked envelope), transit, delivery, completion.
 * Choosing a shipping rate or creating a label never counts as shipped. Local Pickup: payment, getting ready,
 * handover. A cancelled or refunded order has no timeline (its status says why).
 */
export function orderProgress(o: OrderListRow, pickup = false): ProgressStep[] {
  if (isCancelled(o) || isRefunded(o)) return [];
  const paid = o.payment_status === "paid";
  const delivered = o.status === "delivered" || o.shipping_status === "delivered";
  const payLabel = paid ? "Payment confirmed" : "Awaiting payment";
  const finished = delivered && (o.status === "completed" || !!o.payout_paid_at || !!o.buyer_received_at);
  let raw: { key: string; label: string; done: boolean; at?: string | null }[];
  if (pickup) {
    raw = [{ key: "paid", label: payLabel, done: paid, at: o.paid_at }, { key: "ready", label: "Getting ready", done: paid && delivered }, { key: "delivered", label: "Picked up", done: delivered, at: o.delivered_at }];
  } else if (isUntrackedEnvelope(o)) {
    const mailed = !!o.envelope_mailed_at;
    raw = [
      { key: "paid", label: payLabel, done: paid, at: o.paid_at },
      // A mailed envelope was prepared, even when the seller never pressed "Mark packed".
      { key: "prepared", label: "Preparing shipment", done: paid && (!!o.packed_at || mailed), at: o.packed_at },
      { key: "mailed", label: "Mailed by seller", done: paid && mailed, at: o.envelope_mailed_at ?? o.shipped_at },
      { key: "delivered", label: "Received", done: paid && !!o.buyer_received_at, at: o.buyer_received_at },
      { key: "completed", label: "Completed", done: paid && !!o.buyer_received_at, at: o.buyer_received_at },
    ];
  } else {
    const scanned = !!o.first_scan_at;
    // A package the carrier delivered has necessarily travelled: "In transit" must not reopen once delivery is recorded.
    const moving = o.shipping_status === "in_transit" || (scanned && !!o.carrier_delivered_at);
    const labelled = !!o.label_purchased_at || !!o.label_url || !!o.tracking_number;
    raw = [
      { key: "paid", label: payLabel, done: paid, at: o.paid_at },
      { key: "prepared", label: "Preparing shipment", done: paid && (!!o.packed_at || scanned), at: o.packed_at },
      { key: "label", label: "Label created", done: paid && labelled, at: o.label_purchased_at },
      { key: "accepted", label: "Carrier accepted", done: paid && scanned, at: o.first_scan_at },
      { key: "transit", label: "In transit", done: paid && moving },
      { key: "delivered", label: "Delivered", done: paid && !!o.carrier_delivered_at, at: o.carrier_delivered_at },
      { key: "completed", label: "Completed", done: paid && finished },
    ];
  }
  const firstOpen = raw.findIndex((s) => !s.done);
  return raw.map((s, i) => ({ key: s.key, label: s.label, state: s.done ? "done" : i === firstOpen ? "current" : "todo", ...(s.at ? { at: s.at } : {}) }));
}

/** One order can sit in a status tab and, when it is a Local Pickup, in the Pickup tab. Refunded and cancelled orders leave the active tabs. */
export function orderInTab(o: OrderListRow, tab: OrderTab, pickup = false): boolean {
  if (tab === "all") return true;
  if (tab === "refunded") return isRefunded(o);
  if (tab === "cancelled") return isCancelled(o) && !isRefunded(o);
  if (tab === "pickup") return pickup;
  if (isCancelled(o) || isRefunded(o)) return false;
  const pay = o.payment_status || "awaiting_payment";
  // A won auction that is not paid yet is a commitment with its own place; it never mixes with open checkouts.
  if (tab === "payment") return isUnpaidWin(o);
  if (tab === "awaiting") return pay === "awaiting_payment" && !o.stream_id;
  if (tab === "to_ship") return pay === "paid" && !pickup && (o.status === "pending" || o.status === "paid" || o.status === "processing" || !o.status);
  if (tab === "delivered") return o.status === "delivered" || o.status === "completed" || o.shipping_status === "delivered";
  if (tab === "shipped") return o.status === "shipped" || o.status === "in_transit" || o.shipping_status === "shipped" || o.shipping_status === "in_transit";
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

/** Seller work uses the same fulfillment states as the buyer's Processing list. */
export function sellerWorkTab(o: OrderListRow, pickup = false): "awaiting" | "to_ship" | "pickup" | null {
  if (isCancelled(o) || isRefunded(o) || !["pending", "paid", "processing", ""].includes(o.status ?? "")) return null;
  if (o.payment_status === "paid") return pickup ? "pickup" : "to_ship";
  return (o.payment_status ?? "awaiting_payment") === "awaiting_payment" ? "awaiting" : null;
}
