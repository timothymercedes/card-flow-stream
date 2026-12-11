import type { SupabaseClient } from "@supabase/supabase-js";

export type ListingStat = { hearts: number; offers: number; bids: number };
export type ListingStats = { hearts: boolean; offers: boolean; bids: boolean; byId: Record<string, ListingStat> };

/**
 * Real activity on the caller's own listings, as totals only: how many members saved each one, how many offers
 * are waiting for an answer and how many bids were placed. Never who. A count that can't be read is reported as
 * unavailable rather than shown as zero.
 */
export async function sellerListingStats(db: SupabaseClient<any>, sellerId: string): Promise<ListingStats> {
  const { data: mine, error } = await db.from("listings").select("id").eq("seller_id", sellerId).order("created_at", { ascending: false }).limit(1000);
  const out: ListingStats = { hearts: false, offers: false, bids: false, byId: {} };
  if (error || !mine?.length) return out;
  const ids = mine.map((r) => String(r.id));
  const bump = (id: string, key: keyof ListingStat) => { (out.byId[id] ??= { hearts: 0, offers: 0, bids: 0 })[key]++; };
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const nowIso = new Date().toISOString();
  const [hearts, bids, offers] = await Promise.all([
    Promise.all(chunks.map((c) => db.from("listing_favorites").select("listing_id").in("listing_id", c).limit(10000))),
    Promise.all(chunks.map((c) => db.from("listing_bids").select("listing_id").in("listing_id", c).limit(10000))),
    db.from("offers").select("listing_id").eq("seller_id", sellerId).eq("status", "pending").gt("expires_at", nowIso).limit(5000),
  ]);
  if (hearts.every((r) => !r.error)) { out.hearts = true; for (const r of hearts) for (const x of r.data ?? []) bump(String(x.listing_id), "hearts"); }
  if (bids.every((r) => !r.error)) { out.bids = true; for (const r of bids) for (const x of r.data ?? []) bump(String(x.listing_id), "bids"); }
  if (!offers.error) { out.offers = true; for (const x of offers.data ?? []) if (x.listing_id) bump(String(x.listing_id), "offers"); }
  return out;
}
