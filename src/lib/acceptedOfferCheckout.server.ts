// Server-only: the unpaid order behind an accepted Marketplace offer, and what the cart shows for it.
import { acceptedOfferCartInfo, offerOrderAmounts, offerOrdersSince, offerOrderWithinOffer, orderBelongsToOffer, validateAcceptedOffer, type CartAcceptedOffers } from "./acceptedOfferOrder";
import { offerPastDeadline, offerPayDeadline } from "./acceptedOfferRelease";

export const OFFER_EXPIRED_MESSAGE = "This accepted offer was not paid within 3 hours, so it has expired. You were not charged.";
const expirySetting = () => process.env["ACCEPTED_OFFER_EXPIRY_FROM"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const LISTING_COLUMNS = "id,seller_id,channel,closed_by,closed_winner_id,closed_at,shipping_price,title,image_url,price,buy_now_price";

async function syncSellerShipping(admin: Db, userId: string, sellerId: string) {
  try {
    const { applyCombinedShipping } = await import("./shippingEnforce.server");
    const { data: group } = await admin.from("orders")
      .select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id")
      .eq("buyer_id", userId).eq("seller_id", sellerId).eq("payment_status", "awaiting_payment").limit(200);
    await applyCombinedShipping(admin, group ?? []);
  } catch (e) { console.error("offer order shipping sync failed", e); }
}

/**
 * The winning buyer's one unpaid order for an accepted offer, created at the offer price when missing.
 * The order's id is the offer's id, so two requests at the same moment can never create two orders.
 * `onlyWhenNew` (the cart) never recreates an order once any order for this listing and buyer exists.
 */
export async function ensureAcceptedOfferOrder(admin: Db, userId: string, listingId: string, opts: { onlyWhenNew?: boolean } = {}):
  Promise<{ error: string; needsAddress?: boolean } | { orderId: string; alreadyPaid: boolean }> {
  const { data: listing } = await admin.from("listings").select(LISTING_COLUMNS).eq("id", listingId).maybeSingle();
  const { data: offer } = await admin.from("offers").select("id,buyer_id,status,amount,listing_id,created_at")
    .eq("listing_id", listingId).eq("buyer_id", userId).eq("status", "accepted")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const check = validateAcceptedOffer({ offer, listing, callerId: userId });
  if (!check.ok) return { error: check.reason };
  // Once the 3-hour payment time has run out the offer can no longer be paid; the timed release puts the item back on sale.
  if (offerPastDeadline(listing.closed_at, expirySetting(), Date.now())) return { error: OFFER_EXPIRED_MESSAGE };

  // Only orders made since this offer was sent belong to it: an earlier purchase of another unit of the same listing
  // is a different sale and must never make this offer look paid.
  const since = offerOrdersSince(offer.created_at);
  const { data: existing } = await admin.from("orders")
    .select("id,payment_status,amount,shipping_amount").eq("listing_id", listingId).eq("buyer_id", userId)
    .in("payment_status", ["awaiting_payment", "paid"]).gte("created_at", since).limit(1).maybeSingle();
  if (existing) {
    // The item part of an unpaid offer order is always exactly the accepted offer, never the listing price.
    if (existing.payment_status === "awaiting_payment" && !offerOrderWithinOffer(existing, check.amount)) {
      const fixed = offerOrderAmounts(check.amount, Number(existing.shipping_amount || 0));
      await admin.from("orders").update(fixed).eq("id", existing.id).eq("payment_status", "awaiting_payment");
    }
    return { orderId: existing.id as string, alreadyPaid: existing.payment_status === "paid" };
  }
  if (opts.onlyWhenNew) {
    const { count } = await admin.from("orders").select("id", { count: "exact", head: true }).eq("listing_id", listingId).eq("buyer_id", userId).gte("created_at", since);
    if ((count ?? 0) > 0) return { error: "This offer already has an order" };
  }

  const { data: p } = await admin.from("profiles")
    .select("full_name,username,address_line1,address_city,address_state,address_zip,address_country")
    .eq("id", userId).maybeSingle();
  if (!p?.address_line1 || !p?.address_city || !p?.address_zip) return { error: "Add your shipping address in Settings before paying", needsAddress: true };
  const { error } = await admin.from("orders").insert({
    id: offer.id,
    listing_id: listing.id, buyer_id: userId, seller_id: listing.seller_id,
    title: listing.title, item_image_url: listing.image_url,
    ...offerOrderAmounts(check.amount, check.shipping), quantity: 1,
    status: "pending", payment_status: "awaiting_payment",
    idempotency_key: `offer:${offer.id}`,
    ship_name: p.full_name || p.username || "", ship_address: p.address_line1, ship_city: p.address_city,
    ship_state: p.address_state || "", ship_zip: p.address_zip, ship_country: p.address_country || "US",
  });
  if (error) {
    // Another request created it a moment ago: use that order instead of making a second one.
    const { data: same } = await admin.from("orders").select("id,payment_status,buyer_id").eq("id", offer.id).maybeSingle();
    if (same?.buyer_id === userId && (same.payment_status === "awaiting_payment" || same.payment_status === "paid")) {
      return { orderId: same.id as string, alreadyPaid: same.payment_status === "paid" };
    }
    return { error: same ? "This offer's order is no longer open" : error.message };
  }
  // Shipping follows the same rules as every Marketplace order, combined with anything else unpaid from this seller.
  await syncSellerShipping(admin, userId, listing.seller_id);
  return { orderId: offer.id as string, alreadyPaid: false };
}

/** Puts every accepted offer the buyer has not paid into their cart at the offer price, and describes each one. */
export async function loadCartAcceptedOffers(admin: Db, userId: string): Promise<CartAcceptedOffers> {
  const out: CartAcceptedOffers = { byOrderId: {}, needAddress: [] };
  const { data: listings } = await admin.from("listings").select(LISTING_COLUMNS)
    .eq("closed_by", "offer").eq("closed_winner_id", userId).order("closed_at", { ascending: false }).limit(20);
  if (!listings?.length) return out;
  const ids = listings.map((l: { id: string }) => l.id);
  const [{ data: offers }, { data: orders }] = await Promise.all([
    admin.from("offers").select("id,listing_id,amount,created_at").in("listing_id", ids).eq("buyer_id", userId).eq("status", "accepted").order("created_at", { ascending: false }),
    admin.from("orders").select("id,listing_id,payment_status,amount,shipping_amount,created_at").in("listing_id", ids).eq("buyer_id", userId),
  ]);
  for (const l of listings) {
    const offer = (offers ?? []).find((o: { listing_id: string }) => o.listing_id === l.id);
    if (!offer) continue;
    const info = { ...acceptedOfferCartInfo(offer.amount, l), listingId: l.id as string, payBy: offerPayDeadline(l.closed_at, expirySetting())?.toISOString() ?? null };
    // Only orders made since this offer was sent are its own; an earlier purchase of another unit is a different sale.
    const mine = (orders ?? []).filter((o: { listing_id: string; created_at: string }) => o.listing_id === l.id && orderBelongsToOffer(o.created_at, offer.created_at));
    let unpaid = mine.find((o: { payment_status: string }) => o.payment_status === "awaiting_payment");
    if (!unpaid && mine.length === 0) {
      const made = await ensureAcceptedOfferOrder(admin, userId, l.id, { onlyWhenNew: true });
      if ("orderId" in made && !made.alreadyPaid) unpaid = { id: made.orderId };
      else if ("needsAddress" in made && made.needsAddress) out.needAddress.push({ ...info, listingId: l.id, title: l.title ?? "Item", imageUrl: l.image_url ?? null });
    } else if (unpaid && !offerOrderWithinOffer(unpaid, offer.amount)) {
      const fixed = offerOrderAmounts(info.offerCents / 100, Number(unpaid.shipping_amount || 0));
      await admin.from("orders").update(fixed).eq("id", unpaid.id).eq("payment_status", "awaiting_payment");
    }
    if (unpaid) out.byOrderId[unpaid.id as string] = info;
  }
  return out;
}

/**
 * Last check before a payment starts: an order that belongs to an accepted offer is charged the offer for the
 * item, never the listing price, and cannot be paid once its 3-hour payment time has run out.
 */
export async function assertOfferOrdersPayable(admin: Db, userId: string, orders: Array<{ id: string; listing_id?: string | null; stream_id?: string | null; amount: number | string; shipping_amount?: number | string | null }>, nowMs = Date.now()): Promise<void> {
  const ids = [...new Set(orders.filter((o) => o.listing_id && !o.stream_id).map((o) => o.listing_id as string))];
  if (!ids.length) return;
  const { data: listings, error } = await admin.from("listings").select("id,closed_at").in("id", ids).eq("closed_by", "offer").eq("closed_winner_id", userId);
  if (error) throw new Error("Your accepted offer could not be checked. Nothing was charged; please try again.");
  if (!listings?.length) return;
  const { data: offers, error: offerError } = await admin.from("offers").select("listing_id,amount").in("listing_id", listings.map((l: { id: string }) => l.id)).eq("buyer_id", userId).eq("status", "accepted");
  if (offerError) throw new Error("Your accepted offer could not be checked. Nothing was charged; please try again.");
  for (const l of listings as Array<{ id: string; closed_at: string | null }>) {
    const offer = (offers ?? []).find((o: { listing_id: string }) => o.listing_id === l.id);
    if (!offer) continue;
    if (offerPastDeadline(l.closed_at, expirySetting(), nowMs)) throw new Error(OFFER_EXPIRED_MESSAGE);
    for (const o of orders.filter((x) => x.listing_id === l.id)) {
      if (!offerOrderWithinOffer(o, offer.amount)) throw new Error("This item's price does not match your accepted offer. Nothing was charged; reopen your cart and try again.");
    }
  }
}
