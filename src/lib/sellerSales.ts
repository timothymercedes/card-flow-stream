/**
 * Seller Hub "Offers & Sales" rules (pure, client-safe).
 * One place decides which tab a record belongs to and which actions a seller may take, so the screen,
 * the server and the notices agree. Cancelling an unpaid sale and reposting the item are two separate
 * seller actions: cancelling never puts the item back on sale by itself.
 */
import { OFFER_PAY_WINDOW_MINUTES } from "./acceptedOfferRelease";

export const SALES_TABS = [
  { key: "incoming", label: "Incoming Offers" },
  { key: "awaiting_payment", label: "Awaiting Payment" },
  { key: "completed", label: "Completed Sales" },
  { key: "declined", label: "Declined Offers" },
  { key: "cancelled", label: "Cancelled Orders" },
  { key: "expired", label: "Expired Offers" },
  { key: "repost", label: "Eligible Items to Repost" },
] as const;
export type SalesTab = (typeof SALES_TABS)[number]["key"];

/** The payment window a seller must wait out before cancelling an unpaid sale. */
export const UNPAID_CANCEL_WINDOW_MINUTES = OFFER_PAY_WINDOW_MINUTES;
/** At most one reminder per unpaid sale inside one payment window. */
export const REMINDER_GAP_MINUTES = OFFER_PAY_WINDOW_MINUTES;
/** A reminder is pointless in the last minutes of the window or before the buyer has had a moment to pay. */
export const REMINDER_EARLIEST_MINUTES = 5;

export type OfferLike = { id: string; listing_id: string; buyer_id: string; amount: number | string; status: string; created_at: string; expires_at?: string | null; buyer_username?: string | null; counter_amount?: number | string | null };
export type OrderLike = {
  id: string; listing_id: string | null; buyer_id: string | null; amount: number | string; shipping_amount?: number | string | null; status: string | null; payment_status: string | null; created_at: string; paid_at?: string | null; title?: string | null; item_image_url?: string | null; stream_id?: string | null; idempotency_key?: string | null;
  // Read only to decide whether a refunded unit is still with the seller.
  quantity?: number | null; refunded_at?: string | null; refunded_amount?: number | string | null; company_retail?: boolean | null;
  tracking_number?: string | null; label_url?: string | null; label_transaction_id?: string | null; label_purchased_at?: string | null; label_purchase_started_at?: string | null;
  envelope_mailed_at?: string | null; shipped_at?: string | null; first_scan_at?: string | null; dropoff_scanned_at?: string | null; carrier_delivered_at?: string | null; delivered_at?: string | null;
  shipping_status?: string | null; prep_status?: string | null;
};
export type ListingLike = { id: string; title?: string | null; image_url?: string | null; price?: number | string | null; buy_now_price?: number | string | null; closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null; expires_at?: string | null; product_details?: unknown; is_auction?: boolean | null; vault_card_id?: string | null; quantity?: number | null; sold_count?: number | null };

const cents = (v: unknown) => { const n = Math.round(Number(v ?? 0) * 100); return Number.isFinite(n) ? Math.max(0, n) : 0; };
const ms = (v: string | null | undefined) => { const n = v ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };

export function offerTab(o: OfferLike, nowMs: number): SalesTab | null {
  switch (o.status) {
    // A counteroffer the buyer has not answered stays with the open offers until its time runs out.
    case "pending": case "countered": { const exp = ms(o.expires_at); return exp !== null && exp <= nowMs ? "expired" : "incoming"; }
    // An accepted offer is a sale waiting for payment; once paid it is shown by its order, never as a second entry.
    case "accepted": return "awaiting_payment";
    case "rejected": return "declined";
    case "expired": return "expired";
    case "cancelled": return "cancelled";
    default: return null;
  }
}

export function orderTab(o: OrderLike): SalesTab | null {
  if (o.payment_status === "paid") return "completed";
  if (o.payment_status === "awaiting_payment" && o.status !== "cancelled") return "awaiting_payment";
  if (o.status === "cancelled" || o.payment_status === "cancelled") return "cancelled";
  return null;
}

/** True when this unpaid order came from an accepted offer (its id is the offer's id). */
export const isOfferOrder = (o: Pick<OrderLike, "id" | "idempotency_key">, offerIds: ReadonlySet<string>) =>
  offerIds.has(o.id) || String(o.idempotency_key ?? "").startsWith("offer:");

/** When the buyer's time to pay began: acceptance for an offer, the order itself for Buy Now. */
export function payWindowStart(order: OrderLike, listing: ListingLike | null, fromOffer: boolean): number | null {
  if (fromOffer && listing?.closed_by === "offer" && listing.closed_winner_id === order.buyer_id) return ms(listing.closed_at);
  return ms(order.created_at);
}
export function payBy(order: OrderLike, listing: ListingLike | null, fromOffer: boolean): Date | null {
  const start = payWindowStart(order, listing, fromOffer);
  return start === null ? null : new Date(start + UNPAID_CANCEL_WINDOW_MINUTES * 60_000);
}

export type CancelCheck = { ok: true } | { ok: false; reason: "not_yours" | "not_unpaid" | "live_order" | "window_open" | "unknown_start"; message: string };

/** May the seller cancel this unpaid sale now? Paid orders always go through refunds instead. */
export function canCancelUnpaid(order: OrderLike, listing: ListingLike | null, fromOffer: boolean, sellerId: string, orderSellerId: string | null, nowMs: number): CancelCheck {
  if (!orderSellerId || orderSellerId !== sellerId) return { ok: false, reason: "not_yours", message: "This sale belongs to another seller." };
  if (order.payment_status !== "awaiting_payment" || order.status === "cancelled") return { ok: false, reason: "not_unpaid", message: "Only unpaid sales can be cancelled here. Paid orders follow the refund and cancellation policy." };
  if (order.stream_id) return { ok: false, reason: "live_order", message: "Live show sales are handled from the show's payment log." };
  const by = payBy(order, listing, fromOffer);
  if (by === null) return { ok: false, reason: "unknown_start", message: "The payment window for this sale could not be read. Nothing was changed." };
  if (nowMs < by.getTime()) return { ok: false, reason: "window_open", message: `The buyer still has until ${by.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} to pay.` };
  return { ok: true };
}

export type ReminderCheck = { ok: true } | { ok: false; message: string };
export function canRemind(order: OrderLike, listing: ListingLike | null, fromOffer: boolean, lastReminderAt: string | null, nowMs: number): ReminderCheck {
  if (order.payment_status !== "awaiting_payment" || order.status === "cancelled") return { ok: false, message: "This sale is not waiting for payment." };
  const start = payWindowStart(order, listing, fromOffer);
  if (start !== null && nowMs - start < REMINDER_EARLIEST_MINUTES * 60_000) return { ok: false, message: "The buyer was just notified. You can send a reminder in a few minutes." };
  const last = ms(lastReminderAt);
  if (last !== null && nowMs - last < REMINDER_GAP_MINUTES * 60_000) return { ok: false, message: "A reminder was already sent for this payment window." };
  return { ok: true };
}

/** The note a cancelled sale leaves on its listing so it waits for the seller to repost it. */
export type RepostNote = { eligible: true; cancelled_at: string; restore_expires_at: string | null; source: "offer" | "buy_now" };
export function repostNote(listing: ListingLike): RepostNote | null {
  const pd = listing.product_details as { repost?: Partial<RepostNote> } | null | undefined;
  const r = pd?.repost;
  return r && r.eligible === true && typeof r.cancelled_at === "string" ? { eligible: true, cancelled_at: r.cancelled_at, restore_expires_at: typeof r.restore_expires_at === "string" ? r.restore_expires_at : null, source: r.source === "offer" ? "offer" : "buy_now" } : null;
}

export type RepostCheck = { ok: true; expiresAt: string } | { ok: false; message: string };
/** Reposting restores the same listing (price, photos, description, condition, shipping, selling methods untouched). */
export function canRepost(listing: ListingLike & { seller_id?: string | null }, sellerId: string, activeOrders: number, nowMs: number): RepostCheck {
  if (listing.seller_id !== sellerId) return { ok: false, message: "This item belongs to another seller." };
  const note = repostNote(listing);
  if (!note) return { ok: false, message: "This item is not waiting to be reposted." };
  if (listing.closed_at) return { ok: false, message: "This item is still held by a sale. Cancel that unpaid sale first." };
  if (activeOrders > 0) return { ok: false, message: "This item still has a sale in progress, so it cannot be reposted yet." };
  const kept = ms(note.restore_expires_at);
  const thirtyDays = nowMs + 30 * 86_400_000;
  return { ok: true, expiresAt: new Date(kept !== null && kept > thirtyDays ? kept : thirtyDays).toISOString() };
}

/**
 * A unit whose paid order was cancelled and fully refunded before anything was shipped is still with the seller.
 * It is never put back on sale by itself: it waits under "Eligible Items to Repost" and the seller decides.
 * Returns the reason it does NOT qualify, or null when it does. Anything unclear does not qualify.
 */
export const REFUND_REPOST = {
  notYours: "This item belongs to another seller.",
  notRefunded: "Only an order that was cancelled and fully refunded before shipping can be reposted here.",
  shipped: "This order already has a label, postage or a shipment, so its item cannot be reposted here.",
  disputed: "This order has a dispute or a payment review, so its item cannot be reposted here.",
  otherKind: "This kind of sale is not reposted here. Edit the listing instead, or contact Support.",
  already: "This refunded item was already reposted.",
  held: "This listing is held for a buyer right now. Repost the refunded item after that sale is paid or released.",
  closed: "This listing was closed another way, so the refunded item cannot be added back to it. Create a new listing for it.",
  changed: "The listing changed while the item was being reposted. Nothing was changed; refresh and try again.",
  unread: "The order or its listing could not be read. Nothing was changed.",
  done: "Item reposted. The refunded unit is back in this listing's stock.",
} as const;
const SHIPPED_STATES = new Set(["label_created", "shipped", "in_transit", "out_for_delivery", "delivered", "ready_for_dropoff"]);
export function refundedUnitProblem(o: OrderLike & { seller_id?: string | null }, listing: (ListingLike & { seller_id?: string | null }) | null, sellerId: string, extra: { disputed: boolean; postage: boolean }): string | null {
  if (!o.seller_id || o.seller_id !== sellerId || !listing || listing.seller_id !== sellerId) return REFUND_REPOST.notYours;
  if (o.stream_id || !o.listing_id || o.listing_id !== listing.id || o.company_retail || listing.is_auction || listing.vault_card_id) return REFUND_REPOST.otherKind;
  // Full refund only: a partly refunded order still stands as a sale.
  const paid = cents(o.amount), back = cents(o.refunded_amount);
  if (o.status !== "cancelled" || o.payment_status !== "refunded" || !o.paid_at || !o.refunded_at || paid <= 0 || back < paid) return REFUND_REPOST.notRefunded;
  if (o.tracking_number || o.label_url || o.label_transaction_id || o.label_purchased_at || o.label_purchase_started_at || o.envelope_mailed_at || o.shipped_at || o.first_scan_at || o.dropoff_scanned_at || o.carrier_delivered_at || o.delivered_at
    || SHIPPED_STATES.has(String(o.shipping_status ?? "")) || ["ready_for_dropoff", "shipped", "delivered"].includes(String(o.prep_status ?? "")) || extra.postage) return REFUND_REPOST.shipped;
  if (extra.disputed) return REFUND_REPOST.disputed;
  if (refundReposted(listing).includes(o.id)) return REFUND_REPOST.already;
  return null;
}
/**
 * The listing is still marked as held by the very offer this refunded order paid (the last unit was sold, so nothing
 * reopened it). That hold is spent. A hold for another buyer, one made after this order was paid, or one with an unpaid
 * sale still waiting, is a live hold and is never cleared here.
 */
export function ownSpentHold(listing: ListingLike, order: Pick<OrderLike, "buyer_id" | "paid_at">, otherUnpaid: boolean): boolean {
  const closed = ms(listing.closed_at), paid = ms(order.paid_at);
  return !otherUnpaid && listing.closed_by === "offer" && !!order.buyer_id && listing.closed_winner_id === order.buyer_id && closed !== null && paid !== null && closed <= paid;
}
/** Order ids whose refunded unit was already added back to this listing. */
export function refundReposted(listing: ListingLike): string[] {
  const list = (listing.product_details as { refund_reposts?: unknown } | null | undefined)?.refund_reposts;
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
}
/**
 * The listing change for one refunded unit. The sold count never drops below the units whose sales still stand
 * (`standingUnits`), so a repeated request or a lost record can never put a sold unit back on sale.
 */
export function refundRepostPlan(listing: ListingLike, order: Pick<OrderLike, "id" | "quantity" | "buyer_id" | "paid_at">, standingUnits: number, nowMs: number, otherUnpaid = false):
  { ok: true; soldCount: number; reopen: boolean; expiresAt: string | null; productDetails: Record<string, unknown> } | { ok: false; message: string } {
  if (listing.closed_at && listing.closed_by === "offer" && !ownSpentHold(listing, order, otherUnpaid)) return { ok: false, message: REFUND_REPOST.held };
  if (listing.closed_at && listing.closed_by !== "buy_now" && listing.closed_by !== "offer") return { ok: false, message: REFUND_REPOST.closed };
  const stock = Math.max(1, Number(listing.quantity ?? 1) || 1), sold = Math.max(0, Number(listing.sold_count ?? 0) || 0);
  const units = Math.max(1, Number(order.quantity ?? 1) || 1);
  const soldCount = Math.min(stock, Math.max(Math.max(0, standingUnits), sold - units));
  const exp = ms(listing.expires_at);
  const pd = { ...((listing.product_details ?? {}) as Record<string, unknown>), refund_reposts: [...new Set([...refundReposted(listing), order.id])] };
  return { ok: true, soldCount, reopen: !!listing.closed_at && soldCount < stock, expiresAt: exp !== null && exp > nowMs ? null : new Date(nowMs + 30 * 86_400_000).toISOString(), productDetails: pd };
}

export type SalesRow = {
  key: string; tab: SalesTab; listingId: string | null; offerId: string | null; orderId: string | null;
  title: string; imageUrl: string | null; buyerName: string | null;
  listedCents: number | null; offeredCents: number | null; acceptedCents: number | null; paidItemCents: number | null;
  paymentStatus: string | null; createdAt: string; acceptedAt: string | null; payBy: string | null; paidAt: string | null; offerExpiresAt: string | null;
  counterCents: number | null; awaitingBuyer: boolean; canCounter: boolean;
  canAccept: boolean; canDecline: boolean; canRemind: boolean; canCancel: boolean; cancelNote: string | null; canRepost: boolean;
};

export function buildSalesRows(input: { sellerId: string; offers: OfferLike[]; orders: (OrderLike & { seller_id?: string | null })[]; listings: (ListingLike & { seller_id?: string | null })[]; buyerNames: Record<string, string>; lastReminders: Record<string, string>; nowMs: number; disputedOrderIds?: ReadonlySet<string>; postageOrderIds?: ReadonlySet<string>; refundChecksRead?: boolean }): SalesRow[] {
  const { sellerId, nowMs } = input;
  const listings = new Map(input.listings.map((l) => [l.id, l]));
  const offerIds = new Set(input.offers.map((o) => o.id));
  const listed = (l: ListingLike | null | undefined) => { const c = cents(l?.buy_now_price) || cents(l?.price); return c > 0 ? c : null; };
  const rows: SalesRow[] = [];
  const base = { listedCents: null, offeredCents: null, acceptedCents: null, paidItemCents: null, paymentStatus: null, acceptedAt: null, payBy: null, paidAt: null, offerExpiresAt: null, counterCents: null, awaitingBuyer: false, canCounter: false, canAccept: false, canDecline: false, canRemind: false, canCancel: false, cancelNote: null, canRepost: false } as const;
  for (const o of input.offers) {
    let tab = offerTab(o, nowMs); if (!tab) continue;
    const l = listings.get(o.listing_id) ?? null;
    const order = input.orders.find((r) => r.id === o.id) ?? null;
    const accepted = o.status === "accepted";
    const countered = o.status === "countered";
    let payByIso: string | null = null;
    let note: string | null = null;
    if (accepted) {
      // One entry per sale. With an order, the order is the entry (Awaiting Payment, Completed Sales or Cancelled Orders).
      if (order && orderTab(order)) continue;
      const held = !!l?.closed_at && l.closed_by === "offer" && l.closed_winner_id === o.buyer_id;
      const start = held ? ms(l?.closed_at) : null;
      if (order) tab = order.paid_at ? "completed" : "awaiting_payment";
      // Accepted but the item is no longer held for this buyer and no order exists: the acceptance is over.
      else if (!held) tab = "expired";
      if (tab === "awaiting_payment" && start !== null) {
        payByIso = new Date(start + UNPAID_CANCEL_WINDOW_MINUTES * 60_000).toISOString();
        if (!order) note = "The buyer has not opened checkout yet. The item is held for them until the pay-by time.";
      }
    }
    rows.push({ ...base, payBy: payByIso, cancelNote: note, key: `offer:${o.id}`, tab, listingId: o.listing_id, offerId: o.id, orderId: order?.id ?? null,
      title: l?.title ?? order?.title ?? "Item", imageUrl: l?.image_url ?? order?.item_image_url ?? null, buyerName: input.buyerNames[o.buyer_id] ?? o.buyer_username ?? null,
      listedCents: listed(l), offeredCents: cents(o.amount), acceptedCents: accepted ? cents(o.amount) : null,
      paymentStatus: accepted ? (order?.payment_status ?? "awaiting_payment") : null, createdAt: o.created_at,
      acceptedAt: accepted && l?.closed_by === "offer" ? l.closed_at ?? null : null, offerExpiresAt: o.expires_at ?? null, paidAt: order?.paid_at ?? null,
      counterCents: countered && cents(o.counter_amount) > 0 ? cents(o.counter_amount) : null, awaitingBuyer: tab === "incoming" && countered,
      // The seller's own counter replaces the buyer's price, so the old price can no longer be accepted.
      canAccept: tab === "incoming" && !countered && !l?.closed_at, canCounter: tab === "incoming" && !countered && !l?.closed_at, canDecline: tab === "incoming" });
  }
  for (const o of input.orders) {
    const tab = orderTab(o); if (!tab || !o.listing_id || o.stream_id) continue;
    const l = listings.get(o.listing_id) ?? null;
    const fromOffer = isOfferOrder(o, offerIds);
    const itemCents = Math.max(0, cents(o.amount) - cents(o.shipping_amount));
    const cancel = tab === "awaiting_payment" ? canCancelUnpaid(o, l, fromOffer, sellerId, o.seller_id ?? null, nowMs) : null;
    const by = tab === "awaiting_payment" ? payBy(o, l, fromOffer) : null;
    rows.push({ ...base, key: `order:${o.id}`, tab, listingId: o.listing_id, offerId: fromOffer ? o.id : null, orderId: o.id,
      title: o.title ?? l?.title ?? "Item", imageUrl: o.item_image_url ?? l?.image_url ?? null, buyerName: o.buyer_id ? input.buyerNames[o.buyer_id] ?? null : null,
      listedCents: listed(l), acceptedCents: fromOffer ? itemCents : null, paidItemCents: tab === "completed" ? itemCents : null, offeredCents: fromOffer ? itemCents : null,
      paymentStatus: o.payment_status, createdAt: o.created_at, acceptedAt: fromOffer ? l?.closed_at ?? null : null, payBy: by ? by.toISOString() : null, paidAt: o.paid_at ?? null,
      canRemind: tab === "awaiting_payment" && canRemind(o, l, fromOffer, input.lastReminders[o.id] ?? null, nowMs).ok,
      canCancel: cancel?.ok === true, cancelNote: cancel && !cancel.ok ? cancel.message : null });
  }
  // Refunded before shipping: the unit is still with the seller and waits for the seller's choice. Hidden unless
  // disputes and postage could be read for it.
  if (input.refundChecksRead) for (const o of input.orders) {
    const l = o.listing_id ? listings.get(o.listing_id) ?? null : null;
    if (refundedUnitProblem(o, l, sellerId, { disputed: !!input.disputedOrderIds?.has(o.id), postage: !!input.postageOrderIds?.has(o.id) })) continue;
    rows.push({ ...base, key: `refund:${o.id}`, tab: "repost", listingId: o.listing_id, offerId: null, orderId: o.id, title: o.title ?? l?.title ?? "Item", imageUrl: o.item_image_url ?? l?.image_url ?? null,
      buyerName: null, listedCents: listed(l), createdAt: o.refunded_at ?? o.created_at, paymentStatus: "refunded", canRepost: !!l && refundRepostPlan(l, o, 0, nowMs, input.orders.some((x) => x.listing_id === l.id && x.id !== o.id && x.payment_status === "awaiting_payment" && x.status !== "cancelled")).ok });
  }
  for (const l of input.listings) {
    const note = repostNote(l); if (!note) continue;
    const active = input.orders.filter((o) => o.listing_id === l.id && (o.payment_status === "awaiting_payment" || o.payment_status === "paid") && o.status !== "cancelled").length;
    rows.push({ ...base, key: `listing:${l.id}`, tab: "repost", listingId: l.id, offerId: null, orderId: null, title: l.title ?? "Item", imageUrl: l.image_url ?? null, buyerName: null,
      listedCents: listed(l), createdAt: note.cancelled_at, canRepost: canRepost(l, sellerId, active, nowMs).ok });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const tabCounts = (rows: SalesRow[]): Record<SalesTab, number> =>
  Object.fromEntries(SALES_TABS.map((t) => [t.key, rows.filter((r) => r.tab === t.key).length])) as Record<SalesTab, number>;

/**
 * Cancelling an unpaid sale and reposting change real orders and listings. They stay closed until the
 * all-or-nothing database step is approved and the server setting SELLER_CANCEL_REPOST_RELEASED is exactly "true".
 */
export const CANCEL_REPOST_CLOSED_MESSAGE = "Cancelling unpaid sales and reposting are not switched on yet. Nothing was changed.";
export const cancelRepostReleased = (setting: string | undefined): boolean => setting === "true";
