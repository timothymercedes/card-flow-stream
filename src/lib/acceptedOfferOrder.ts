/** Pure rules for turning an accepted Marketplace listing offer into an unpaid order. */
export type AcceptedOfferCheck = {
  offer: { buyer_id: string; status: string; amount: number | string; listing_id: string } | null;
  listing: { id: string; seller_id: string; channel: string | null; closed_by: string | null; closed_winner_id: string | null; shipping_price: number | string | null } | null;
  callerId: string;
};

export function validateAcceptedOffer(c: AcceptedOfferCheck): { ok: true; amount: number; shipping: number } | { ok: false; reason: string } {
  if (!c.offer || !c.listing) return { ok: false, reason: "Offer not found" };
  if (c.offer.buyer_id !== c.callerId) return { ok: false, reason: "Only the buyer can pay for this offer" };
  if (c.offer.status !== "accepted") return { ok: false, reason: "This offer has not been accepted" };
  if ((c.listing.channel ?? "marketplace") !== "marketplace") return { ok: false, reason: "Offers are only available on Marketplace listings" };
  if (c.listing.closed_by !== "offer" || c.listing.closed_winner_id !== c.callerId) return { ok: false, reason: "This listing was not sold to you by offer" };
  const amount = Math.round(Number(c.offer.amount) * 100) / 100;
  if (!(amount >= 0.5)) return { ok: false, reason: "Offer amount is too low to pay" };
  const shipping = Math.max(0, Math.round(Number(c.listing.shipping_price || 0) * 100) / 100);
  return { ok: true, amount, shipping };
}

/**
 * What the unpaid order stores for an accepted offer. The item part is always the accepted offer and
 * shipping is added exactly once: `amount` is item + shipping, so item = amount - shipping_amount.
 */
export function offerOrderAmounts(offerAmount: number, shipping: number): { amount: number; shipping_amount: number } {
  const itemCents = Math.round(offerAmount * 100), shipCents = Math.max(0, Math.round(shipping * 100));
  return { amount: (itemCents + shipCents) / 100, shipping_amount: shipCents / 100 };
}

/** The item part of an order row in cents (its total minus its shipping). */
export function orderItemCents(order: { amount: number | string; shipping_amount?: number | string | null }): number {
  return Math.max(0, Math.round(Number(order.amount) * 100) - Math.round(Number(order.shipping_amount || 0) * 100));
}

export type AcceptedOfferCartInfo = {
  offerCents: number; listPriceCents: number | null;
  /** Set by the server for cart items: which listing the offer is on, and when it must be paid by (null = no time limit). */
  listingId?: string; payBy?: string | null;
};

/** An accepted-offer order may never be charged more than the offer for the item itself. */
export function offerOrderWithinOffer(order: { amount: number | string; shipping_amount?: number | string | null }, offerAmount: number | string): boolean {
  return orderItemCents(order) <= Math.round(Number(offerAmount) * 100);
}

/**
 * What the cart shows for an accepted offer: the offer is the price; the listing's own price is
 * kept only as a reference, and only when it differs. It is never part of what is charged.
 */
export function acceptedOfferCartInfo(offerAmount: number | string, listing: { price?: number | string | null; buy_now_price?: number | string | null }): AcceptedOfferCartInfo {
  const offerCents = Math.round(Number(offerAmount) * 100);
  const list = Number(listing.buy_now_price) > 0 ? Number(listing.buy_now_price) : Number(listing.price ?? 0);
  const listCents = Math.round((Number.isFinite(list) ? list : 0) * 100);
  return { offerCents, listPriceCents: listCents > 0 && listCents !== offerCents ? listCents : null };
}

/** What the cart is told about the buyer's accepted offers. */
export type CartAcceptedOffers = {
  /** Unpaid cart orders that are accepted offers, by order id. */
  byOrderId: Record<string, AcceptedOfferCartInfo>;
  /** Accepted offers that cannot enter the cart until the buyer saves a shipping address. */
  needAddress: Array<AcceptedOfferCartInfo & { listingId: string; title: string; imageUrl: string | null }>;
};
