// Server-only: puts a multi-quantity listing back on sale for its remaining units once an accepted offer was paid.
// Accepting an offer holds the whole listing for the buyer while they pay; after payment only the sold unit is gone.
import { offerSaleLeavesStock } from "./acceptedOfferOrder";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/**
 * For each paid order: if its listing is still held by that buyer's accepted offer and units remain, clear the three
 * hold markers. The update repeats the values it read, so a change made meanwhile (a release, another sale) wins and
 * nothing is overwritten. Safe to repeat; never throws into payment recording.
 */
export async function reopenListingsAfterOfferSale(db: Db, orderIds: string[]): Promise<string[]> {
  const reopened: string[] = [];
  try {
    if (orderIds.length === 0) return reopened;
    const { data: orders } = await db.from("orders").select("id,listing_id,buyer_id,payment_status").in("id", orderIds).eq("payment_status", "paid");
    for (const o of (orders ?? []) as { listing_id: string | null; buyer_id: string | null }[]) {
      if (!o.listing_id || !o.buyer_id) continue;
      const { data: l } = await db.from("listings").select("id,closed_at,closed_by,closed_winner_id,is_auction,quantity,sold_count").eq("id", o.listing_id).maybeSingle();
      if (!offerSaleLeavesStock(l, o.buyer_id)) continue;
      const { data: changed, error } = await db.from("listings").update({ closed_at: null, closed_by: null, closed_winner_id: null })
        .eq("id", l.id).eq("closed_by", "offer").eq("closed_winner_id", o.buyer_id).eq("closed_at", l.closed_at).eq("sold_count", l.sold_count).select("id");
      if (error) console.error("[offer-restock] listing not reopened", l.id, error.code);
      else if (changed?.length) reopened.push(l.id);
    }
  } catch (e) { console.error("[offer-restock] failed", e instanceof Error ? e.message : e); }
  return reopened;
}
