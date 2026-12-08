import { describe, expect, it } from "vitest";
import { bidIsOpen, bidState, liveBidEntries, myBidEntries, type BidListing, type LiveBidShow } from "./myBids";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const base: BidListing = { id: "l1", title: "Card", image_url: null, current_bid: 20, top_bidder_id: "me", auction_ends_at: "2026-12-08T13:00:00Z", auction_status: "active", reserve_price: null, closed_at: null, closed_by: null, closed_winner_id: null };

describe("bid status on Bids & Offers", () => {
  it("shows highest bid or outbid while the auction runs", () => {
    expect(bidState(base, "me", NOW)).toBe("highest");
    expect(bidState({ ...base, top_bidder_id: "other" }, "me", NOW)).toBe("outbid");
  });
  it("shows won or lost once the time has passed", () => {
    const ended = { ...base, auction_ends_at: "2026-12-08T11:00:00Z" };
    expect(bidState(ended, "me", NOW)).toBe("won");
    expect(bidState({ ...ended, top_bidder_id: "other" }, "me", NOW)).toBe("lost");
  });
  it("never calls a bid below the reserve a win until the seller accepts it", () => {
    const ended = { ...base, auction_ends_at: "2026-12-08T11:00:00Z", reserve_price: 50 };
    expect(bidState(ended, "me", NOW)).toBe("reserve_pending");
    expect(bidState({ ...ended, auction_status: "declined_below_reserve" }, "me", NOW)).toBe("not_sold");
    expect(bidState({ ...ended, auction_status: "accepted_below_reserve" }, "me", NOW)).toBe("won");
  });
  it("says sold another way when Buy Now or an offer closed it for someone else", () => {
    const closed = { ...base, auction_status: "sold_early", closed_at: "2026-12-08T11:30:00Z", closed_by: "offer", closed_winner_id: "other" };
    expect(bidState(closed, "me", NOW)).toBe("sold_other");
    expect(bidState({ ...closed, closed_winner_id: "me" }, "me", NOW)).toBe("won");
  });
  it("marks a listing the member can no longer read as no longer listed", () => {
    expect(bidState(undefined, "me", NOW)).toBe("unavailable");
    expect(bidIsOpen("unavailable")).toBe(false);
  });
  it("lists one entry per auction with the member's own highest bid, open auctions first by ending time", () => {
    const later = { ...base, id: "l2", auction_ends_at: "2026-12-08T18:00:00Z", top_bidder_id: "other" };
    const done = { ...base, id: "l3", auction_ends_at: "2026-12-08T09:00:00Z" };
    const rows = myBidEntries([
      { listing_id: "l3", amount: 9, created_at: "2026-12-08T08:00:00Z" },
      { listing_id: "l2", amount: 12, created_at: "2026-12-08T10:00:00Z" },
      { listing_id: "l1", amount: 15, created_at: "2026-12-08T10:30:00Z" },
      { listing_id: "l1", amount: 20, created_at: "2026-12-08T10:45:00Z" },
    ], [base, later, done], "me", NOW);
    expect(rows.map((r) => [r.listingId, r.myBid, r.state])).toEqual([["l1", 20, "highest"], ["l2", 12, "outbid"], ["l3", 9, "won"]]);
  });
});

describe("Live Auction bids on Bids & Offers", () => {
  const show: LiveBidShow = { id: "s1", title: "Friday breaks", is_active: true, round_number: 4, current_bid: 30, current_bidder_id: "me", current_item: "Slab", item_image_url: null, ends_at: null };
  const bid = (stream_id: string, amount: number, round_number: number, created_at: string) => ({ stream_id, amount, round_number, created_at });
  it("lists only the round that is running now, with the member's own highest bid", () => {
    const rows = liveBidEntries([bid("s1", 10, 3, "2026-12-08T10:00:00Z"), bid("s1", 25, 4, "2026-12-08T10:05:00Z"), bid("s1", 30, 4, "2026-12-08T10:06:00Z")], [show], "me");
    expect(rows.map((r) => [r.streamId, r.myBid, r.state])).toEqual([["s1", 30, "highest"]]);
  });
  it("shows outbid when someone else leads the round", () => {
    expect(liveBidEntries([bid("s1", 25, 4, "2026-12-08T10:05:00Z")], [{ ...show, current_bidder_id: "other" }], "me")[0]?.state).toBe("outbid");
  });
  it("lists nothing for a show that ended or a round the member did not bid in", () => {
    expect(liveBidEntries([bid("s1", 25, 4, "2026-12-08T10:05:00Z")], [{ ...show, is_active: false }], "me")).toEqual([]);
    expect(liveBidEntries([bid("s1", 25, 2, "2026-12-08T10:05:00Z")], [show], "me")).toEqual([]);
  });
});
