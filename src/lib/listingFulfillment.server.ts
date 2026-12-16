// Which listings the seller offers for Local Pickup only. Read with the server's access; the database trigger
// orders_enforce_listing_fulfillment is the real guard, this lets the cart explain and tidy up first.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function pickupOnlyListingIds(db: any, listingIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(listingIds)].slice(0, 200);
  if (!ids.length) return new Set();
  const { data, error } = await db.from("listing_pickup_options").select("listing_id,mode").in("listing_id", ids).eq("mode", "pickup");
  if (error) { console.error("[fulfillment] pickup-only read", error.code, error.message); return new Set(); }
  return new Set(((data ?? []) as { listing_id: string }[]).map((r) => String(r.listing_id)));
}
