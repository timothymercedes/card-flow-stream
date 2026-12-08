/** Rules for the "Your bids" list on Bids & Offers. Pure: the page reads rows, these decide what each one means. */

export type BidListing = {
  id: string; title: string; image_url: string | null; current_bid: number | null; top_bidder_id: string | null;
  auction_ends_at: string | null; auction_status: string; reserve_price: number | null;
  closed_at: string | null; closed_by: string | null; closed_winner_id: string | null;
};
export type MyBidRow = { listing_id: string; amount: number; created_at: string };

export type BidState = "highest" | "outbid" | "reserve_pending" | "won" | "not_sold" | "lost" | "sold_other" | "unavailable";

export const BID_STATE_LABEL: Record<BidState, string> = {
  highest: "You have the highest bid",
  outbid: "Outbid",
  reserve_pending: "Ended below the reserve — waiting for the seller",
  won: "Won",
  not_sold: "Ended — not sold",
  lost: "Ended — you did not win",
  sold_other: "Sold another way",
  unavailable: "No longer listed",
};

/** Bids that can still change or still need someone's answer. */
export const bidIsOpen = (s: BidState) => s === "highest" || s === "outbid" || s === "reserve_pending";

export function bidState(l: BidListing | undefined, userId: string, nowMs: number): BidState {
  if (!l) return "unavailable";
  const mine = l.top_bidder_id === userId;
  // Closed by Buy Now or an accepted offer rather than by the auction itself.
  if (l.auction_status === "sold_early" || (l.closed_at && l.closed_by && l.closed_by !== "auction")) return l.closed_winner_id === userId ? "won" : "sold_other";
  const ended = l.auction_status !== "active" || (!!l.auction_ends_at && new Date(l.auction_ends_at).getTime() <= nowMs);
  if (!ended) return mine ? "highest" : "outbid";
  if (!mine) return "lost";
  if (l.auction_status === "declined_below_reserve") return "not_sold";
  const belowReserve = l.reserve_price != null && Number(l.current_bid ?? 0) < Number(l.reserve_price);
  if (belowReserve && l.auction_status === "active") return "reserve_pending";
  if (belowReserve && l.auction_status !== "accepted_below_reserve" && l.auction_status !== "sold") return "not_sold";
  return "won";
}

export type MyBidEntry = { listingId: string; listing: BidListing | undefined; myBid: number; lastBidAt: string; state: BidState; open: boolean };

/** One entry per auction: the member's own highest bid, open auctions first (soonest ending first), then the most recent. */
export function myBidEntries(bids: MyBidRow[], listings: BidListing[], userId: string, nowMs: number): MyBidEntry[] {
  const byId = new Map(listings.map((l) => [l.id, l]));
  const grouped = new Map<string, { myBid: number; lastBidAt: string }>();
  for (const b of bids) {
    const g = grouped.get(b.listing_id);
    if (!g) grouped.set(b.listing_id, { myBid: Number(b.amount), lastBidAt: b.created_at });
    else { g.myBid = Math.max(g.myBid, Number(b.amount)); if (b.created_at > g.lastBidAt) g.lastBidAt = b.created_at; }
  }
  const out: MyBidEntry[] = [...grouped].map(([listingId, g]) => {
    const listing = byId.get(listingId); const state = bidState(listing, userId, nowMs);
    return { listingId, listing, ...g, state, open: bidIsOpen(state) };
  });
  const end = (e: MyBidEntry) => (e.listing?.auction_ends_at ? new Date(e.listing.auction_ends_at).getTime() : Number.MAX_SAFE_INTEGER);
  return out.sort((a, b) => (a.open !== b.open ? (a.open ? -1 : 1) : a.open ? end(a) - end(b) : b.lastBidAt.localeCompare(a.lastBidAt)));
}

// ---- Live Auction bids (inside a live show). Kept apart from Marketplace auctions: a live round lasts seconds or
// minutes, so only bids in the round that is running right now are "open"; a finished round becomes an order if won.
export type LiveBidRow = { stream_id: string; amount: number; round_number: number | null; created_at: string };
export type LiveBidShow = { id: string; title: string; is_active: boolean; round_number: number; current_bid: number | null; current_bidder_id: string | null; current_item: string | null; item_image_url: string | null; ends_at: string | null };
export type LiveBidEntry = { streamId: string; show: LiveBidShow; myBid: number; lastBidAt: string; state: "highest" | "outbid" };

/** One entry per live show for the round running now: the member's own highest bid in that round, and whether it leads. */
export function liveBidEntries(bids: LiveBidRow[], shows: LiveBidShow[], userId: string): LiveBidEntry[] {
  const out: LiveBidEntry[] = [];
  for (const show of shows) {
    if (!show.is_active) continue;
    const mine = bids.filter((b) => b.stream_id === show.id && b.round_number === show.round_number);
    if (mine.length === 0) continue;
    const myBid = Math.max(...mine.map((b) => Number(b.amount)));
    const lastBidAt = mine.reduce((latest, b) => (b.created_at > latest ? b.created_at : latest), "");
    out.push({ streamId: show.id, show, myBid, lastBidAt, state: show.current_bidder_id === userId ? "highest" : "outbid" });
  }
  return out.sort((a, b) => b.lastBidAt.localeCompare(a.lastBidAt));
}
