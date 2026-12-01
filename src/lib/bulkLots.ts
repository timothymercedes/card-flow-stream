// Bulk lots: several items sold together as ONE listing for ONE price.
// Stored in listings.product_details (sale_format + lot_count) so no schema change is needed,
// and the public Marketplace search can filter on it like any other detail.

export const LOT_FORMAT = "bulk_lot";
export const MIN_LOT_COUNT = 2;
export const MAX_LOT_COUNT = 100000;
const LOT_KEYS = ["sale_format", "lot_count"] as const;

type Details = Record<string, unknown> | null | undefined;

export function isBulkLot(details: Details): boolean {
  return details?.["sale_format"] === LOT_FORMAT;
}

/** How many items the lot holds, or null when it is not a lot or the count is unusable. */
export function lotCount(details: Details): number | null {
  if (!isBulkLot(details)) return null;
  const raw = String(details?.["lot_count"] ?? "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= MIN_LOT_COUNT && n <= MAX_LOT_COUNT ? n : null;
}

/** Short label for tiles and chips, e.g. "Bulk lot · 200 items". */
export function lotLabel(details: Details): string | null {
  if (!isBulkLot(details)) return null;
  const n = lotCount(details);
  return n ? `Bulk lot · ${n.toLocaleString("en-US")} items` : "Bulk lot";
}

/** "about $0.25 each" for a lot with a price, so buyers can compare lots. */
export function lotEachLabel(priceDollars: number | null | undefined, details: Details): string | null {
  const n = lotCount(details);
  const price = Number(priceDollars);
  if (!n || !(price > 0)) return null;
  return `about $${(price / n).toFixed(2)} each`;
}

/** Error message when a lot is missing a usable item count, otherwise null. */
export function validateLot(details: Details): string | null {
  if (!isBulkLot(details)) return null;
  return lotCount(details) ? null : `Enter how many items are in the lot (${MIN_LOT_COUNT} or more)`;
}

/** Only the lot fields, so they survive when other details are reset. */
export function lotFields(details: Details): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of LOT_KEYS) if (typeof details?.[k] === "string" && details[k]) out[k] = details[k] as string;
  return out;
}

/** Turn the lot on or off without touching the other details. */
export function setLot<T extends Record<string, string>>(details: T, on: boolean, count = ""): Record<string, string> {
  const rest: Record<string, string> = Object.fromEntries(Object.entries(details).filter(([k]) => !(LOT_KEYS as readonly string[]).includes(k)));
  return on ? { ...rest, sale_format: LOT_FORMAT, lot_count: count } : rest;
}

// Stock: several identical items in one listing; the buyer chooses how many.
export const MAX_STOCK = 999;

/**
 * Error message when the stock count can't be used, otherwise null.
 * More than one in stock is fixed-price only: an auction, offer or trade ends the listing
 * for its first winner, so it can only ever cover one item.
 */
export function validateStock(stock: string | number, methods: { buyNow: boolean; auction: boolean; offers: boolean; trades: boolean }): string | null {
  const n = Number(stock);
  if (!Number.isInteger(n) || n < 1 || n > MAX_STOCK) return `Enter how many you have (1–${MAX_STOCK})`;
  if (n === 1) return null;
  if (!methods.buyNow) return "Turn on Buy Now to sell more than one";
  if (methods.auction || methods.offers || methods.trades) return "More than one in stock works with Buy Now only — turn off Auction, Offers and Trade";
  return null;
}
