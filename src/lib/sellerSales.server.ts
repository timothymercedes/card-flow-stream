// Server-only: Seller Hub "Offers & Sales". Every action re-reads the real records and re-checks that the
// caller is the seller; the browser only names the record. Cancelling and reposting are separate steps.
import { buildSalesRows, canCancelUnpaid, canRemind, canRepost, isOfferOrder, REFUND_REPOST, refundReposted, refundRepostPlan, refundedUnitProblem, type ListingLike, type OfferLike, type OrderLike, type RepostNote, type SalesRow } from "./sellerSales";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
type Result = { ok: true; message: string } | { ok: false; message: string };

const ORDER_COLS = "id,seller_id,buyer_id,listing_id,stream_id,amount,shipping_amount,status,payment_status,created_at,paid_at,title,item_image_url,idempotency_key,stripe_payment_intent_id";
// What decides whether a refunded unit is still with the seller. Every column is one the seller may already read.
const SHIPMENT_COLS = "quantity,refunded_at,refunded_amount,company_retail,tracking_number,label_url,label_transaction_id,label_purchased_at,envelope_mailed_at,shipped_at,first_scan_at,dropoff_scanned_at,carrier_delivered_at,delivered_at,shipping_status,prep_status";
const LISTING_COLS = "id,seller_id,title,image_url,price,buy_now_price,quantity,sold_count,is_auction,vault_card_id,closed_at,closed_by,closed_winner_id,expires_at,product_details";
/** Shipping-history marks that mean postage or a label exists (or its file was opened) for the order. */
const POSTAGE_SOURCES = ["easypost_label_purchase", "easypost_envelope_attempt", "easypost_envelope_postage", "label_file_opened"];
const refundCandidate = (o: OrderLike) => o.status === "cancelled" && o.payment_status === "refunded" && !!o.paid_at && !!o.listing_id;

/** Orders among `ids` that have a dispute or postage on record. `read` is false when either could not be read. */
async function refundBlocks(db: Db, ids: string[]): Promise<{ read: boolean; disputed: Set<string>; postage: Set<string> }> {
  const disputed = new Set<string>(), postage = new Set<string>();
  if (!ids.length) return { read: true, disputed, postage };
  try {
    const [d, p] = await Promise.all([
      db.from("disputes").select("order_id").in("order_id", ids),
      db.from("shipment_events").select("order_id").in("order_id", ids).in("source", POSTAGE_SOURCES),
    ]);
    if (d.error || p.error) return { read: false, disputed, postage };
    for (const r of (d.data ?? []) as Array<{ order_id: string | null }>) if (r.order_id) disputed.add(r.order_id);
    for (const r of (p.data ?? []) as Array<{ order_id: string | null }>) if (r.order_id) postage.add(r.order_id);
    return { read: true, disputed, postage };
  } catch { return { read: false, disputed, postage }; }
}
const reminderBody = (title: string | null | undefined) => `Reminder: “${(title || "your item").slice(0, 80)}” is waiting for payment in your cart.`;
const REMINDER_TYPE = "payment_pending";

async function lastReminders(admin: Db, orders: Array<{ id: string; buyer_id: string | null; title?: string | null }>): Promise<Record<string, string>> {
  const buyers = [...new Set(orders.map((o) => o.buyer_id).filter((v): v is string => !!v))];
  if (!buyers.length) return {};
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data } = await admin.from("notifications").select("user_id,body,created_at").in("user_id", buyers).eq("type", REMINDER_TYPE).gte("created_at", since).order("created_at", { ascending: false }).limit(500);
  const out: Record<string, string> = {};
  for (const o of orders) {
    const hit = ((data ?? []) as Array<{ user_id: string; body: string; created_at: string }>).find((n) => n.user_id === o.buyer_id && n.body === reminderBody(o.title));
    if (hit) out[o.id] = hit.created_at;
  }
  return out;
}

/** Everything the seller's Offers & Sales screen shows. `db` is the seller's own session, so row rules apply. */
export async function loadSellerSales(db: Db, admin: Db, sellerId: string, nowMs = Date.now()): Promise<{ rows: SalesRow[]; failed: boolean }> {
  const since = new Date(nowMs - 120 * 86_400_000).toISOString();
  const [offers, orders, waiting] = await Promise.all([
    db.from("offers").select("*").eq("seller_id", sellerId).gte("created_at", since).order("created_at", { ascending: false }).limit(300),
    db.from("orders").select(`${ORDER_COLS},${SHIPMENT_COLS}`).eq("seller_id", sellerId).not("listing_id", "is", null).is("stream_id", null).gte("created_at", since).order("created_at", { ascending: false }).limit(300),
    db.from("listings").select(LISTING_COLS).eq("seller_id", sellerId).eq("product_details->repost->>eligible", "true").limit(200),
  ]);
  if (offers.error || orders.error) return { rows: [], failed: true };
  const offerRows = (offers.data ?? []) as OfferLike[];
  const orderRows = (orders.data ?? []) as Array<OrderLike & { seller_id: string | null }>;
  const ids = [...new Set([...offerRows.map((o) => o.listing_id), ...orderRows.map((o) => o.listing_id)].filter((v): v is string => !!v))];
  const listed = ids.length ? await db.from("listings").select(LISTING_COLS).in("id", ids) : { data: [] };
  const listings = new Map<string, ListingLike & { seller_id?: string | null }>();
  for (const l of [...((listed.data ?? []) as ListingLike[]), ...((waiting.data ?? []) as ListingLike[])]) listings.set(l.id, l);
  const buyers = [...new Set([...offerRows.map((o) => o.buyer_id), ...orderRows.map((o) => o.buyer_id)].filter((v): v is string => !!v))];
  const names: Record<string, string> = {};
  if (buyers.length) {
    const { data } = await db.rpc("public_profiles_by_ids", { _ids: buyers });
    for (const p of (data ?? []) as Array<{ id: string; username: string | null }>) if (p.username) names[p.id] = p.username;
  }
  const unpaid = orderRows.filter((o) => o.payment_status === "awaiting_payment");
  const reminders = await lastReminders(admin, unpaid).catch(() => ({}));
  const blocks = await refundBlocks(db, orderRows.filter(refundCandidate).map((o) => o.id));
  return { rows: buildSalesRows({ sellerId, offers: offerRows, orders: orderRows, listings: [...listings.values()], buyerNames: names, lastReminders: reminders, nowMs, disputedOrderIds: blocks.disputed, postageOrderIds: blocks.postage, refundChecksRead: blocks.read }), failed: false };
}

export async function acceptOfferAsSeller(db: Db, offerId: string): Promise<Result> {
  const { error } = await db.rpc("accept_listing_offer", { _offer_id: offerId });
  if (error) return { ok: false, message: error.message || "The offer could not be accepted. Nothing was changed." };
  return { ok: true, message: "Offer accepted. The item is now held for this buyer while they pay." };
}

export async function declineOfferAsSeller(db: Db, sellerId: string, offerId: string): Promise<Result> {
  const { data, error } = await db.from("offers").update({ status: "rejected" }).eq("id", offerId).eq("seller_id", sellerId).in("status", ["pending", "countered"]).select("id");
  if (error) return { ok: false, message: "The offer could not be declined. Nothing was changed." };
  if (!data?.length) return { ok: false, message: "This offer is no longer waiting for an answer." };
  return { ok: true, message: "Offer declined." };
}

async function loadSale(admin: Db, orderId: string) {
  const { data: order } = await admin.from("orders").select(ORDER_COLS).eq("id", orderId).maybeSingle();
  if (!order) return null;
  const [{ data: listing }, { data: offer }] = await Promise.all([
    order.listing_id ? admin.from("listings").select(LISTING_COLS).eq("id", order.listing_id).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("offers").select("id,status").eq("id", order.id).maybeSingle(),
  ]);
  const fromOffer = isOfferOrder(order, new Set(offer ? [offer.id as string] : []));
  return { order, listing: (listing ?? null) as (ListingLike & { seller_id?: string | null; quantity?: number | null }) | null, fromOffer, offer };
}

export async function remindBuyer(admin: Db, sellerId: string, orderId: string, nowMs = Date.now()): Promise<Result> {
  const sale = await loadSale(admin, orderId);
  if (!sale || sale.order.seller_id !== sellerId || !sale.order.buyer_id) return { ok: false, message: "This sale was not found." };
  const last = (await lastReminders(admin, [sale.order]))[orderId] ?? null;
  const check = canRemind(sale.order, sale.listing, sale.fromOffer, last, nowMs);
  if (!check.ok) return check;
  const { error } = await admin.rpc("notify_user", { _user_id: sale.order.buyer_id, _type: REMINDER_TYPE, _category: "orders", _body: reminderBody(sale.order.title), _link: "/cart" });
  if (error) { console.error("payment reminder failed", error.message); return { ok: false, message: "The reminder could not be sent. Please try again later." }; }
  return { ok: true, message: "Reminder sent to the buyer." };
}

/** Other unpaid or paid sales still holding this listing, apart from the one being cancelled. */
async function otherActiveOrders(admin: Db, listingId: string, exceptOrderId: string | null): Promise<number> {
  let q = admin.from("orders").select("id", { count: "exact", head: true }).eq("listing_id", listingId).in("payment_status", ["awaiting_payment", "paid", "processing"]).neq("status", "cancelled");
  if (exceptOrderId) q = q.neq("id", exceptOrderId);
  const { count } = await q;
  return count ?? 0;
}

/**
 * Step 1 of 2: the seller cancels an unpaid sale after the payment window. The item is first set aside
 * (not on sale), then the sale is cancelled only if no payment exists or is in progress. The item then
 * waits under "Eligible Items to Repost"; it is never put back on sale here.
 */
export async function cancelUnpaidSale(admin: Db, sellerId: string, orderId: string, nowMs = Date.now()): Promise<Result> {
  const sale = await loadSale(admin, orderId);
  if (!sale) return { ok: false, message: "This sale was not found." };
  const { order, listing, fromOffer } = sale;
  const check = canCancelUnpaid(order, listing, fromOffer, sellerId, order.seller_id, nowMs);
  if (!check.ok) return check;
  if (!listing || listing.seller_id !== sellerId) return { ok: false, message: "The item for this sale could not be read. Nothing was changed." };
  const singleItem = fromOffer || Number(listing.quantity ?? 1) <= 1;
  const pd = (listing.product_details ?? {}) as Record<string, unknown>;
  const note: RepostNote = { eligible: true, cancelled_at: new Date(nowMs).toISOString(), restore_expires_at: listing.expires_at ?? null, source: fromOffer ? "offer" : "buy_now" };
  const setAside = async () => singleItem
    ? admin.from("listings").update({ expires_at: new Date(nowMs).toISOString(), product_details: { ...pd, repost: note } }).eq("id", listing.id).eq("seller_id", sellerId)
    : { error: null };
  const undoSetAside = async () => { if (singleItem) await admin.from("listings").update({ expires_at: listing.expires_at, product_details: pd }).eq("id", listing.id).eq("seller_id", sellerId); };
  const held = await setAside();
  if (held.error) return { ok: false, message: "The item could not be set aside, so the sale was not cancelled." };
  try {
    if (fromOffer) {
      const { releaseAcceptedOffer } = await import("./acceptedOfferRelease.server");
      const { releaseFailureMessage } = await import("./acceptedOfferRelease");
      const r = await releaseAcceptedOffer(admin, { offerId: order.id, buyerId: null, reason: "expired", nowMs });
      if (!r.ok) { await undoSetAside(); return { ok: false, message: releaseFailureMessage(r.code) ?? "The sale could not be cancelled. Nothing was changed." }; }
    } else {
      const { closeOpenCheckouts } = await import("./acceptedOfferRelease.server");
      const { checkoutStripes } = await import("./paymentClients.server");
      const stripes = checkoutStripes();
      for (const stripe of stripes) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const closed = await closeOpenCheckouts(stripe as any, order.buyer_id, [order.id], order.stripe_payment_intent_id ? [order.stripe_payment_intent_id] : [], nowMs);
        if (!closed.ok) { await undoSetAside(); return { ok: false, message: closed.code === "already_paid" ? "The buyer has paid for this item, so it cannot be cancelled here." : "A payment for this item is in progress. Please check again in a few minutes." }; }
      }
      const { data, error } = await admin.from("orders").update({ status: "cancelled", payment_status: "cancelled" }).eq("id", order.id).eq("seller_id", sellerId).eq("payment_status", "awaiting_payment").select("id");
      if (error || !data?.length) { await undoSetAside(); return { ok: false, message: "The sale changed while it was being cancelled. Nothing was changed; please refresh." }; }
      // The buyer is told by the existing order-status notice when the order becomes cancelled; no second notice here.
    }
  } catch (e) {
    console.error("seller cancel unpaid failed", e);
    await undoSetAside();
    return { ok: false, message: "The sale could not be cancelled. Nothing was changed." };
  }
  return { ok: true, message: singleItem ? "Sale cancelled and the buyer was told. The item is now under Eligible Items to Repost." : "Sale cancelled and the buyer was told. That unit is available again on your listing." };
}

/** Step 2 of 2: the seller chooses to put the same listing back on sale, exactly as it was. */
export async function repostItem(admin: Db, sellerId: string, listingId: string, nowMs = Date.now()): Promise<Result> {
  const { data: listing } = await admin.from("listings").select(LISTING_COLS).eq("id", listingId).maybeSingle();
  if (!listing) return { ok: false, message: "This item was not found." };
  const check = canRepost(listing, sellerId, await otherActiveOrders(admin, listingId, null), nowMs);
  if (!check.ok) return check;
  const pd = { ...((listing.product_details ?? {}) as Record<string, unknown>) };
  delete pd["repost"];
  const { data, error } = await admin.from("listings").update({ expires_at: check.expiresAt, product_details: pd }).eq("id", listingId).eq("seller_id", sellerId).is("closed_at", null).select("id");
  if (error || !data?.length) return { ok: false, message: "The item could not be reposted. Nothing was changed." };
  return { ok: true, message: "Item reposted with its original price, photos, description and selling options." };
}

/**
 * The seller's choice to put a refunded, never-shipped unit back into its listing's stock. Everything is re-read with
 * the trusted client: the order must be the seller's, cancelled and fully refunded, with no label, postage, shipment or
 * dispute. The listing is changed in one conditional update that repeats the values it read, records the order so the
 * same refund is never credited twice, and never lowers the sold count below the sales that still stand.
 * No money, refund record or ledger entry is read for writing or changed here.
 */
export async function repostRefundedUnit(admin: Db, sellerId: string, orderId: string, nowMs = Date.now()): Promise<Result> {
  const { data: order, error } = await admin.from("orders").select(`${ORDER_COLS},${SHIPMENT_COLS},label_purchase_started_at`).eq("id", orderId).maybeSingle();
  if (error) return { ok: false, message: REFUND_REPOST.unread };
  if (!order || order.seller_id !== sellerId) return { ok: false, message: REFUND_REPOST.notYours };
  if (!order.listing_id) return { ok: false, message: REFUND_REPOST.otherKind };
  const [listed, blocks, others, unpaid] = await Promise.all([
    admin.from("listings").select(LISTING_COLS).eq("id", order.listing_id).maybeSingle(),
    refundBlocks(admin, [order.id]),
    admin.from("orders").select("id,quantity").eq("listing_id", order.listing_id).not("paid_at", "is", null).neq("id", order.id).limit(1000),
    admin.from("orders").select("id").eq("listing_id", order.listing_id).in("payment_status", ["awaiting_payment", "processing"]).neq("status", "cancelled").neq("id", order.id).limit(1),
  ]);
  const listing = listed.data as (ListingLike & { seller_id?: string | null }) | null;
  if (listed.error || others.error || unpaid.error || !blocks.read || !listing) return { ok: false, message: REFUND_REPOST.unread };
  const problem = refundedUnitProblem(order, listing, sellerId, { disputed: blocks.disputed.has(order.id), postage: blocks.postage.has(order.id) });
  if (problem) return { ok: false, message: problem };
  // Every other sale that was ever paid still counts as sold, except units the seller already chose to repost.
  const credited = new Set(refundReposted(listing));
  const standing = ((others.data ?? []) as Array<{ id: string; quantity: number | null }>).filter((o) => !credited.has(o.id)).reduce((n, o) => n + Math.max(1, Number(o.quantity ?? 1) || 1), 0);
  const plan = refundRepostPlan(listing, order, standing, nowMs, ((unpaid.data ?? []) as unknown[]).length > 0);
  if (!plan.ok) return plan;
  let q = admin.from("listings").update({
    sold_count: plan.soldCount, product_details: plan.productDetails,
    ...(plan.reopen ? { closed_at: null, closed_by: null, closed_winner_id: null } : {}),
    ...(plan.expiresAt ? { expires_at: plan.expiresAt } : {}),
  }).eq("id", listing.id).eq("seller_id", sellerId).eq("sold_count", Number(listing.sold_count ?? 0));
  // The close markers are repeated exactly as read, so a new hold or sale made meanwhile wins.
  if (!listing.closed_at) q = q.is("closed_at", null);
  else { q = q.eq("closed_at", listing.closed_at).eq("closed_by", listing.closed_by); q = listing.closed_winner_id ? q.eq("closed_winner_id", listing.closed_winner_id) : q.is("closed_winner_id", null); }
  const saved = await q.select("id");
  if (saved.error) { console.error("[refund-repost] listing not changed", listing.id, saved.error.code); return { ok: false, message: REFUND_REPOST.changed }; }
  if (!saved.data?.length) return { ok: false, message: REFUND_REPOST.changed };
  return { ok: true, message: REFUND_REPOST.done };
}
