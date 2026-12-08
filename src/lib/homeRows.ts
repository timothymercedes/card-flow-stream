/**
 * Homepage row rules (pure, client-safe).
 * Trending Marketplace mixes paid promotions with organically trending listings: promotions are always
 * labelled, take a limited number of places, rotate fairly, and no seller can fill the row.
 * Marketplace (Recently Added) is ordered by the original publication date only, so editing a listing
 * never moves it up.
 */
export type RowListing = { id: string; sellerId: string | null };
export type TrendingSlot<T> = { item: T; promoted: boolean };

const hash = (text: string, seed: number) => {
  let h = (seed | 0) ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); h ^= h >>> 15; }
  return h >>> 0;
};

/**
 * @param organic  listings ranked by genuine engagement, best first
 * @param promoted listings with a running paid promotion (any order)
 * @param seed     changes over time so every running promotion gets its turn
 */
export function mixTrending<T extends RowListing>(organic: T[], promoted: T[], opts: { limit?: number; perSeller?: number; promotedSlots?: number; seed?: number } = {}): TrendingSlot<T>[] {
  const limit = Math.max(1, opts.limit ?? 10), perSeller = Math.max(1, opts.perSeller ?? 2), slots = Math.max(0, opts.promotedSlots ?? 2), seed = opts.seed ?? 0;
  const perSellerCount = new Map<string, number>();
  const room = (l: RowListing) => !l.sellerId || (perSellerCount.get(l.sellerId) ?? 0) < perSeller;
  const take = (l: RowListing) => { if (l.sellerId) perSellerCount.set(l.sellerId, (perSellerCount.get(l.sellerId) ?? 0) + 1); };

  // One promoted place per seller at most; who gets the places rotates with the seed.
  const promotedSellers = new Set<string>(), picked: T[] = [], seenIds = new Set<string>();
  for (const p of [...promoted].sort((a, b) => hash(a.id, seed) - hash(b.id, seed) || a.id.localeCompare(b.id))) {
    if (picked.length >= slots) break;
    if (seenIds.has(p.id) || (p.sellerId && promotedSellers.has(p.sellerId))) continue;
    seenIds.add(p.id); if (p.sellerId) promotedSellers.add(p.sellerId);
    picked.push(p); take(p);
  }
  const promotedIds = new Set(picked.map((p) => p.id));
  const regular: T[] = [];
  for (const o of organic) {
    if (regular.length + picked.length >= limit) break;
    if (promotedIds.has(o.id) || seenIds.has(o.id) || !room(o)) continue;
    seenIds.add(o.id); take(o); regular.push(o);
  }
  // Organic listings lead; promotions sit in the second and fourth places when there are listings around them.
  const out: TrendingSlot<T>[] = regular.map((item) => ({ item, promoted: false }));
  picked.forEach((item, i) => out.splice(Math.min(out.length, 1 + i * 2), 0, { item, promoted: true }));
  return out.slice(0, limit);
}

/** Newest first by the date a listing was first published. An edit date is never looked at. */
export function recentlyAdded<T extends { id: string; created_at: string }>(rows: T[], limit = 10): T[] {
  return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)).slice(0, Math.max(1, limit));
}

/** The ways a Marketplace listing can be bought, for its card. */
export function sellingMethods(l: { is_auction?: boolean | null; listing_type?: string | null; buy_now_price?: number | null; price?: number | null; accepts_offers?: boolean | null }): string[] {
  const out: string[] = [];
  const auction = l.is_auction === true || l.listing_type === "auction";
  if (auction) out.push("Auction");
  if (Number(l.buy_now_price ?? 0) > 0 || (!auction && Number(l.price ?? 0) > 0)) out.push("Buy Now");
  if (l.accepts_offers === true) out.push("Make Offer");
  return out;
}

export type PublicationRow = { id: string; sellerId: string | null; title: string; imageUrl: string | null; created_at: string; cancelled?: boolean; sold?: boolean };
const sameProduct = (l: PublicationRow) => `${l.sellerId ?? ""}|${l.title.trim().toLowerCase().replace(/\s+/g, " ")}|${l.imageUrl ?? ""}`;

/**
 * The date a listing counts as first published, for Recently Added.
 * A listing that repeats a product the same seller cancelled unsold within the look-back window keeps the
 * date of that earlier listing, so cancelling and reposting never moves it up. A genuine restock (the
 * earlier listing sold) and a different product (other title or photo) count as new.
 * `history` is the seller's own earlier listings; without it the rule can only see what is listed now.
 */
export function originalPublication(listing: PublicationRow, history: PublicationRow[], windowDays = 30): string {
  const key = sameProduct(listing), floor = Date.parse(listing.created_at) - windowDays * 86_400_000;
  let earliest = listing.created_at;
  for (const h of history) {
    if (h.id === listing.id || sameProduct(h) !== key || h.sold === true || h.cancelled !== true) continue;
    if (Date.parse(h.created_at) < floor || h.created_at >= earliest) continue;
    earliest = h.created_at;
  }
  return earliest;
}

/** One card per identical product from one seller among the listings on sale now: the earliest one stands for the rest. */
export function dropActiveDuplicates<T extends PublicationRow>(rows: T[]): T[] {
  const first = new Map<string, T>();
  for (const r of rows) { const k = sameProduct(r), had = first.get(k); if (!had || r.created_at < had.created_at) first.set(k, r); }
  return rows.filter((r) => first.get(sameProduct(r)) === r);
}

