// Decides whether an unpaid cart item can still be bought (pure, client-safe).
// An item is "sold" once someone else's payment took the last one, or the listing closed for another buyer.
export const CART_SOLD_MESSAGE = "1 or more items in your cart has been sold.";

export type CartOrderRef = { id: string; buyer_id?: string | null; listing_id?: string | null; stream_id?: string | null; quantity?: number | null };
export type CartListingState = { id: string; quantity?: number | null; sold_count?: number | null; closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null };

export function cartOrderSold(order: CartOrderRef, listing: CartListingState | null | undefined): boolean {
  // Live-show wins belong to their buyer already, and an order with no listing has nothing to sell out.
  if (!order.listing_id || order.stream_id || !listing) return false;
  if (listing.closed_at) {
    // A listing closed for this buyer (their accepted offer or winning bid) is theirs to pay for.
    if (listing.closed_by !== "trade" && listing.closed_winner_id && listing.closed_winner_id === order.buyer_id) return false;
    return true;
  }
  const stock = Math.max(1, Number(listing.quantity ?? 1) || 1);
  const left = stock - Math.max(0, Number(listing.sold_count ?? 0) || 0);
  return left < Math.max(1, Number(order.quantity ?? 1) || 1);
}

export function soldOrderIds(orders: CartOrderRef[], listings: CartListingState[]): string[] {
  const byId = new Map(listings.map((l) => [l.id, l]));
  return orders.filter((o) => cartOrderSold(o, o.listing_id ? byId.get(o.listing_id) : null)).map((o) => o.id);
}

/** Cart money for one seller: sold items stay on screen but are never part of what is due. */
export function payableCartTotals<T extends { id: string; amount: number | string; shipping_amount?: number | string | null }>(items: T[], sold: ReadonlySet<string>) {
  const payable = items.filter((o) => !sold.has(o.id));
  const cents = (v: unknown) => Math.round(Number(v || 0) * 100);
  const shippingCents = payable.reduce((a, o) => a + cents(o.shipping_amount), 0);
  const totalCents = payable.reduce((a, o) => a + cents(o.amount), 0);
  return { payable, soldCount: items.length - payable.length, itemsCents: Math.max(0, totalCents - shippingCents), shippingCents, totalCents };
}
