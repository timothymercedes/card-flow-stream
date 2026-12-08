/**
 * What a buyer may review about a product from the cart or checkout (pure, client-safe).
 * Built only from the buyer's own order row plus the listing they could already open;
 * opening it never changes the cart, the shipping choice or an accepted price.
 */
import { listingGallery } from "./listingPhotos";

export type CartOrderLike = {
  id: string; title?: string | null; item_image_url?: string | null; listing_id?: string | null; seller_id?: string | null;
  amount?: number | string | null; shipping_amount?: number | string | null; quantity?: number | null; stream_id?: string | null;
};
export type CartListingLike = {
  id: string; title?: string | null; description?: string | null; condition?: string | null; category?: string | null;
  price?: number | string | null; buy_now_price?: number | string | null; image_url?: string | null; back_image_url?: string | null;
  product_details?: unknown;
} | null;

export type CartProductInfo = {
  title: string; photos: string[]; description: string | null; condition: string | null; category: string | null;
  /** What this buyer pays for the item itself, in cents (never the listing price when an offer was accepted). */
  payCents: number; shippingCents: number; quantity: number;
  /** The seller's own listed price, shown for reference only; null when unknown. */
  listedCents: number | null;
  /** The accepted offer, when this cart line is one. */
  acceptedOfferCents: number | null;
  grading: { company: string; grade: string | null; cert: string | null } | null;
  /** True when the listing itself could not be read (ended or private): only the order's own details are shown. */
  limited: boolean;
  source: "live" | "marketplace";
};

const toCents = (v: unknown): number => { const n = Math.round(Number(v ?? 0) * 100); return Number.isFinite(n) && n > 0 ? n : 0; };
const text = (v: unknown): string | null => { const s = typeof v === "string" ? v.trim() : ""; return s ? s : null; };

export function cartProductInfo(order: CartOrderLike, listing: CartListingLike, acceptedOffer?: { offerCents?: number | null; listPriceCents?: number | null } | null): CartProductInfo {
  const shippingCents = toCents(order.shipping_amount);
  const payCents = Math.max(0, toCents(order.amount) - shippingCents);
  const pd = (listing?.product_details ?? null) as Record<string, unknown> | null;
  const gallery = listing ? listingGallery(listing) : [];
  const photos = gallery.length ? gallery : [order.item_image_url].filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u));
  const company = text(pd?.["grading_company"]);
  const listedFromListing = toCents(listing?.buy_now_price) || toCents(listing?.price);
  const listedCents = acceptedOffer?.listPriceCents ?? (listedFromListing > 0 ? listedFromListing : null);
  return {
    title: text(listing?.title) ?? text(order.title) ?? "Item",
    photos, description: text(listing?.description), condition: text(listing?.condition), category: text(listing?.category),
    payCents, shippingCents, quantity: Math.max(1, Math.floor(Number(order.quantity ?? 1)) || 1),
    listedCents: listedCents != null && listedCents > 0 ? listedCents : null,
    acceptedOfferCents: acceptedOffer ? (acceptedOffer.offerCents ?? payCents) : null,
    grading: company ? { company, grade: text(pd?.["grade"]), cert: text(pd?.["cert_number"]) ?? text(pd?.["grading_cert"]) } : null,
    limited: !listing,
    source: order.stream_id ? "live" : "marketplace",
  };
}

/** Average star rating from a seller's reviews; null when there are none (never shown as zero). */
export function sellerRating(reviews: { rating?: number | null }[]): { average: number; count: number } | null {
  const valid = reviews.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  if (!valid.length) return null;
  return { average: Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10, count: valid.length };
}
