// One answer to "can this listing still be bought?", shared by every screen that shows listings (pure, client-safe).
// The database refuses bids, offers and orders on a closed listing; this decides what people are shown.
export type AvailabilityListing = {
  id?: string; visibility?: string | null; auction_status?: string | null; expires_at?: string | null;
  closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null;
  quantity?: number | null; sold_count?: number | null;
};
export type AvailabilityState = "available" | "reserved" | "sold" | "cancelled" | "expired" | "unavailable";
export const AVAILABILITY_COLUMNS = "id,visibility,auction_status,expires_at,closed_at,closed_by,closed_winner_id,quantity,sold_count";

export const AVAILABILITY_LABEL: Record<AvailabilityState, string> = {
  available: "Available", reserved: "Reserved", sold: "Sold", cancelled: "Cancelled", expired: "Expired", unavailable: "Unavailable",
};

function stockLeft(l: AvailabilityListing) {
  const stock = Math.max(1, Number(l.quantity ?? 1) || 1);
  return stock - Math.max(0, Number(l.sold_count ?? 0) || 0);
}

/** A missing listing (deleted, hidden or not readable) is never treated as buyable. */
export function listingAvailability(l: AvailabilityListing | null | undefined, now = Date.now()): AvailabilityState {
  if (!l) return "unavailable";
  if (stockLeft(l) <= 0) return "sold";
  if (l.closed_at) {
    // An accepted offer holds the item for its buyer until it is paid; it only counts as sold once payment lands.
    return l.closed_by === "offer" ? "reserved" : "sold";
  }
  if (l.auction_status === "cancelled") return "cancelled";
  if (["draft", "private"].includes(l.auction_status ?? "") || (l.visibility != null && l.visibility !== "public")) return "unavailable";
  if (l.expires_at && Date.parse(l.expires_at) <= now) return "expired";
  return "available";
}

export const listingBuyable = (l: AvailabilityListing | null | undefined, now = Date.now()) => listingAvailability(l, now) === "available";

/** Status wording for one viewer: the buyer an item is held for sees that it is theirs to pay for. */
export function availabilityNotice(l: AvailabilityListing | null | undefined, viewerId?: string | null, now = Date.now()): string | null {
  const state = listingAvailability(l, now);
  if (state === "available") return null;
  if (state === "reserved") return viewerId && l?.closed_winner_id === viewerId
    ? "Your offer was accepted — this item is held for you until you pay."
    : "Reserved — awaiting buyer payment. It becomes available again if the payment is not completed.";
  if (state === "sold") {
    const how = l?.closed_by === "trade" ? " via trade" : l?.closed_by === "auction" ? " at auction" : l?.closed_by === "offer" ? " via accepted offer" : "";
    return `Sold${how} — no longer available.`;
  }
  if (state === "cancelled") return "The seller cancelled this listing — it is no longer available.";
  if (state === "expired") return "This listing has expired and can't be bought.";
  return "This listing is not available.";
}

/** Keeps only the items the fresh states say can still be bought; an item with no fresh state is dropped. */
export function keepBuyable<T extends { id: string }>(items: T[], states: AvailabilityListing[], now = Date.now()): T[] {
  const byId = new Map(states.map((s) => [s.id, s]));
  return items.filter((item) => listingBuyable(byId.get(item.id), now));
}
