/**
 * Homepage row rules (pure, client-safe).
 * Trending Marketplace has three levels, always in this order: running paid promotions, running free
 * promotions, then listings with genuine engagement. A lower level never appears above a higher one,
 * promotions are always labelled, and a listing appears once, at its highest level.
 * Marketplace (Recently Added) is ordered by the original publication date only, so editing a listing
 * never moves it up.
 */
export type RowListing = { id: string; sellerId: string | null; /** Same seller, title and picture: one product. */ productKey?: string; /** When a running promotion ends (server time). */ endsAt?: string };
export type TrendTier = "paid" | "free" | "organic";
export type TrendingSlot<T> = { item: T; promoted: boolean; tier: TrendTier };

const hash = (text: string, seed: number) => {
  let h = (seed | 0) ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); h ^= h >>> 15; }
  return h >>> 0;
};

/**
 * @param organic listings ranked by genuine engagement, best first (the caller applies the people rule)
 * @param paid    listings with a running paid promotion (any order); they need no engagement
 * @param free    listings with a running free promotion (any order); they need no engagement
 * @param seed    settles the order of promotions that carry no end time; with one, the soonest to end comes first
 * The caller passes only listings that can be bought now, so a sold or closed listing is never placed,
 * whatever promotion time it has left. `perSeller` limits organic places only: a promotion keeps its place.
 */
export function mixTrending<T extends RowListing>(organic: T[], paid: T[], free: T[], opts: { limit?: number; perSeller?: number; seed?: number } = {}): TrendingSlot<T>[] {
  const limit = Math.max(1, opts.limit ?? 10), perSeller = Math.max(1, opts.perSeller ?? 2), seed = opts.seed ?? 0;
  const seenIds = new Set<string>(), seenProducts = new Set<string>(), perSellerCount = new Map<string, number>();
  const out: TrendingSlot<T>[] = [];
  const fresh = (l: T) => !seenIds.has(l.id) && !(l.productKey && seenProducts.has(l.productKey));
  const add = (item: T, tier: TrendTier) => {
    seenIds.add(item.id); if (item.productKey) seenProducts.add(item.productKey);
    if (item.sellerId) perSellerCount.set(item.sellerId, (perSellerCount.get(item.sellerId) ?? 0) + 1);
    out.push({ item, promoted: tier !== "organic", tier });
  };
  // Inside a level the promotion that ends soonest comes first; the seed only settles promotions without an end time.
  const rotated = (list: T[]) => [...list].sort((a, b) => (a.endsAt ?? "9").localeCompare(b.endsAt ?? "9") || hash(a.id, seed) - hash(b.id, seed) || a.id.localeCompare(b.id));
  for (const p of rotated(paid)) { if (out.length >= limit) break; if (fresh(p)) add(p, "paid"); }
  for (const f of rotated(free)) { if (out.length >= limit) break; if (fresh(f)) add(f, "free"); }
  for (const o of organic) {
    if (out.length >= limit) break;
    if (!fresh(o) || (o.sellerId && (perSellerCount.get(o.sellerId) ?? 0) >= perSeller)) continue;
    add(o, "organic");
  }
  return out;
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


/** One entry per seller, in the order their first item appears, so one seller's promotions take one place. */
export function groupBySeller<T extends { seller_id: string | null }>(items: readonly T[]): Array<{ sellerId: string; items: T[] }> {
  const out: Array<{ sellerId: string; items: T[] }> = [], at = new Map<string, number>();
  for (const item of items) {
    const key = item.seller_id ?? "";
    const i = at.get(key);
    if (i === undefined) { at.set(key, out.length); out.push({ sellerId: key, items: [item] }); } else out[i]!.items.push(item);
  }
  return out;
}

/** Promotion order: paid before free, and inside each the promotion that ends soonest first. */
export function promotedOrder<T extends { boost_ends_at?: string }>(paid: readonly T[], free: readonly T[]): T[] {
  const soonest = (a: T, b: T) => (a.boost_ends_at ?? "9").localeCompare(b.boost_ends_at ?? "9");
  return [...[...paid].sort(soonest), ...[...free].sort(soonest)];
}

export function boostAnnouncementText(name: string, count: number): string {
  return count === 1 ? `${name} boosted an item. Check it out!` : `${name} boosted ${count} Marketplace items. Check them out!`;
}

/**
 * The time a promotion has left, from the end time the server recorded: "Ends in 2h 35m", "Ends in 45m 12s",
 * "Ends in 8m 24s". Null once it has run out (or the time is unreadable), so nothing expired is ever labelled.
 */
export function promoCountdown(endsAt: string | null | undefined, now: number): string | null {
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (!Number.isFinite(end) || end <= now) return null;
  const total = Math.floor((end - now) / 1000), d = Math.floor(total / 86_400), h = Math.floor((total % 86_400) / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (d > 0) return `Ends in ${d}d ${h}h`;
  if (h > 0) return `Ends in ${h}h ${m}m`;
  if (m > 0) return `Ends in ${m}m ${s}s`;
  return `Ends in ${s}s`;
}

/** The soonest end among running promotions, or null when none is running. */
export function soonestEnd(ends: ReadonlyArray<string | null | undefined>, now: number): string | null {
  let best: string | null = null;
  for (const e of ends) { if (!e) continue; const t = Date.parse(e); if (Number.isFinite(t) && t > now && (!best || t < Date.parse(best))) best = e; }
  return best;
}
