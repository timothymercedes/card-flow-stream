/** Pure rules for completing a timed Marketplace auction: who won, at what price, and whether it can be paid. */
export type AuctionListing = {
  id: string; seller_id: string; channel?: string | null; is_auction?: boolean | null; is_demo?: boolean | null;
  auction_status?: string | null; auction_ends_at?: string | null; current_bid?: number | string | null;
  reserve_price?: number | string | null; top_bidder_id?: string | null; shipping_price?: number | string | null;
  closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null;
};
export type AuctionWin = { ok: true; winnerId: string; amount: number; shipping: number; alreadyClosed: boolean } | { ok: false; reason: string };

/** The winner is the highest bidder once the timer has run out and the reserve is met (or the seller accepted below it). */
export function auctionWin(l: AuctionListing | null | undefined, nowMs: number): AuctionWin {
  if (!l) return { ok: false, reason: "Listing not found" };
  if ((l.channel ?? "marketplace") !== "marketplace" || !l.is_auction || l.is_demo) return { ok: false, reason: "This listing is not a Marketplace auction" };
  const amount = Math.round(Number(l.current_bid ?? 0) * 100) / 100;
  if (!l.top_bidder_id || !(amount >= 0.5)) return { ok: false, reason: "This auction has no winning bid" };
  const shipping = Math.max(0, Math.round(Number(l.shipping_price || 0) * 100) / 100);
  if (l.closed_at) {
    return l.closed_by === "auction" && l.closed_winner_id === l.top_bidder_id
      ? { ok: true, winnerId: l.top_bidder_id, amount, shipping, alreadyClosed: true }
      : { ok: false, reason: "This listing sold another way" };
  }
  if (!l.auction_ends_at || Date.parse(l.auction_ends_at) > nowMs) return { ok: false, reason: "This auction has not ended yet" };
  const status = l.auction_status ?? "active";
  if (status === "declined_below_reserve" || status === "cancelled") return { ok: false, reason: "This auction ended without a sale" };
  const reserve = l.reserve_price == null ? 0 : Number(l.reserve_price);
  if (amount < reserve && status !== "accepted_below_reserve") return { ok: false, reason: "The reserve was not met; the seller has not accepted the top bid" };
  if (status !== "active" && status !== "accepted_below_reserve") return { ok: false, reason: "This auction is no longer open" };
  return { ok: true, winnerId: l.top_bidder_id, amount, shipping, alreadyClosed: false };
}
