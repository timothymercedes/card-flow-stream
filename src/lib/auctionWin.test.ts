import { describe, expect, it } from "vitest";
import { auctionWin, type AuctionListing } from "./auctionWin";

const now = Date.parse("2026-12-12T13:00:00Z");
const ended: AuctionListing = { id: "l", seller_id: "s", channel: "marketplace", is_auction: true, auction_status: "active", auction_ends_at: "2026-12-12T12:59:00Z", current_bid: 42, top_bidder_id: "w", shipping_price: 5 };

describe("who wins a timed Marketplace auction", () => {
  it("the highest bidder wins at their bid once the timer has run out", () => {
    expect(auctionWin(ended, now)).toEqual({ ok: true, winnerId: "w", amount: 42, shipping: 5, alreadyClosed: false });
  });
  it("nobody wins while the auction is still running or when there was no bid", () => {
    expect(auctionWin({ ...ended, auction_ends_at: "2026-12-12T13:00:01Z" }, now).ok).toBe(false);
    expect(auctionWin({ ...ended, top_bidder_id: null, current_bid: null }, now).ok).toBe(false);
  });
  it("a bid below the reserve wins only after the seller accepts it", () => {
    expect(auctionWin({ ...ended, reserve_price: 50 }, now).ok).toBe(false);
    expect(auctionWin({ ...ended, reserve_price: 50, auction_status: "accepted_below_reserve" }, now).ok).toBe(true);
    expect(auctionWin({ ...ended, reserve_price: 50, auction_status: "declined_below_reserve" }, now).ok).toBe(false);
  });
  it("an auction that sold another way, was cancelled, or is a PB Store or PB Bazaar item has no auction winner", () => {
    expect(auctionWin({ ...ended, closed_at: "2026-12-12T12:00:00Z", closed_by: "offer", closed_winner_id: "x" }, now).ok).toBe(false);
    expect(auctionWin({ ...ended, auction_status: "cancelled" }, now).ok).toBe(false);
    expect(auctionWin({ ...ended, channel: "bazaar" }, now).ok).toBe(false);
  });
  it("an auction already completed for its winner stays theirs to pay", () => {
    expect(auctionWin({ ...ended, auction_status: "sold", closed_at: "2026-12-12T13:00:00Z", closed_by: "auction", closed_winner_id: "w" }, now)).toMatchObject({ ok: true, alreadyClosed: true });
  });
});
