import { z } from "zod";

/**
 * Shipping quotes never take a caller-chosen seller. The server derives the
 * seller from a transaction the caller can legitimately price: their own
 * account (seller preview), a public active listing, or their own unpaid orders.
 */
export const quoteContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("self") }),
  z.object({ kind: z.literal("listing"), listingId: z.guid() }),
  z.object({ kind: z.literal("orders"), orderIds: z.array(z.guid()).min(1).max(50) }),
]);
export type QuoteContext = z.infer<typeof quoteContextSchema>;

export type QuoteListing = {
  id: string; seller_id: string | null; visibility: string | null; expires_at: string | null;
  closed_at: string | null; is_demo: boolean | null; auction_status: string | null;
};
export type QuoteOrder = { id: string; buyer_id: string | null; seller_id: string | null };
export type QuoteSeller = { id: string; is_seller: boolean | null; seller_status: string | null };

const HIDDEN_LISTING_STATES = new Set(["draft", "private", "cancelled"]);

export function listingAllowsQuote(listing: QuoteListing | null | undefined, callerId: string, now = Date.now()): boolean {
  if (!listing || !listing.seller_id || listing.seller_id === callerId) return false;
  if (listing.visibility !== "public" || listing.closed_at || listing.is_demo) return false;
  if (!listing.expires_at || Date.parse(listing.expires_at) <= now) return false;
  return !HIDDEN_LISTING_STATES.has(String(listing.auction_status ?? ""));
}

/** Returns the seller whose origin may be used, or null when the caller has no right to this quote. */
export function resolveQuoteSellerId(
  ctx: QuoteContext,
  callerId: string,
  rows: { listing?: QuoteListing | null; orders?: QuoteOrder[] | null },
  now = Date.now(),
): string | null {
  if (!callerId) return null;
  if (ctx.kind === "self") return callerId;
  if (ctx.kind === "listing") {
    return rows.listing?.id === ctx.listingId && listingAllowsQuote(rows.listing, callerId, now) ? rows.listing.seller_id : null;
  }
  const wanted = new Set(ctx.orderIds);
  const orders = rows.orders ?? [];
  if (orders.length !== wanted.size || !orders.every((o) => wanted.has(o.id))) return null;
  const sellers = new Set(orders.map((o) => o.seller_id));
  const [seller] = [...sellers];
  if (sellers.size !== 1 || !seller || seller === callerId) return null;
  return orders.every((o) => o.buyer_id === callerId) ? seller : null;
}

/**
 * A seller authorizes origin-based quoting by publishing as an approved seller
 * (listing / order contexts). Their own preview needs no approval.
 */
export function sellerAuthorizesQuotes(seller: QuoteSeller | null | undefined, ctx: QuoteContext, callerId: string): boolean {
  if (!seller) return false;
  if (ctx.kind === "self") return seller.id === callerId;
  return seller.id !== callerId && seller.is_seller === true && seller.seller_status === "approved";
}

/** Rates depend on the origin area only; the street and the seller's name never leave the server. */
export function minimalQuoteOrigin(seller: { address_city?: string | null; address_state?: string | null; address_zip?: string | null }, country: string) {
  return { name: "Seller", street1: "—", city: seller.address_city ?? "", state: seller.address_state ?? "", zip: seller.address_zip ?? "", country };
}
