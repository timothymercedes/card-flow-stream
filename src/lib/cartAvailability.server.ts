// Server-only: which of these unpaid orders can no longer be bought. Reads listing stock with the
// server's own access, because a closed listing may no longer be readable by the buyer.
import { soldOrderIds, type CartOrderRef } from "./cartAvailability";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export async function findSoldOrderIds(db: Db, orders: CartOrderRef[]): Promise<string[]> {
  const ids = [...new Set(orders.filter((o) => o.listing_id && !o.stream_id).map((o) => o.listing_id as string))];
  if (!ids.length) return [];
  const { data, error } = await db.from("listings").select("id,quantity,sold_count,closed_at,closed_by,closed_winner_id").in("id", ids);
  if (error) throw new Error("We couldn't confirm these items are still available. Please try again.");
  return soldOrderIds(orders, data ?? []);
}
