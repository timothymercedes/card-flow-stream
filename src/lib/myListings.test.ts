import { describe, expect, it } from "vitest";
import { filterMyListings, myActions, myStatus, saleMethods, statusCounts, type MyFilters } from "./myListings";
import type { ListingRow } from "./listingEditor";

const now = Date.UTC(2026, 11, 11);
const later = new Date(now + 5 * 86_400_000).toISOString(), earlier = new Date(now - 86_400_000).toISOString();
const row = (over: Partial<ListingRow>): ListingRow => ({
  id: "x", title: "Item", description: null, image_url: null, back_image_url: null, price: 10, buy_now_price: 10, current_bid: null, starting_bid: null, reserve_price: null,
  listing_type: "buy_now", is_auction: false, accepts_offers: false, expires_at: later, auction_ends_at: null, auction_status: "active", visibility: "public", quantity: 1, sold_count: 0,
  shipping_price: 0, category: "Pokémon", condition: "NM", department: "collectibles", product_details: {}, tcg_set: null, tcg_number: null, tcg_year: null, created_at: earlier, ...over,
});
const all: MyFilters = { status: "all", q: "", department: "", sub: "", method: "", fulfillment: "", sort: "newest" };

describe("My Listings", () => {
  it("gives every listing one status", () => {
    expect(myStatus(row({}), now)).toBe("active");
    expect(myStatus(row({ visibility: "draft" }), now)).toBe("draft");
    expect(myStatus(row({ visibility: "private" }), now)).toBe("paused");
    expect(myStatus(row({ expires_at: earlier }), now)).toBe("expired");
    expect(myStatus(row({ closed_at: earlier, closed_by: "offer" }), now)).toBe("reserved");
    expect(myStatus(row({ closed_at: earlier, closed_by: "buy_now" }), now)).toBe("sold");
    expect(myStatus(row({ quantity: 2, sold_count: 2 }), now)).toBe("sold");
    expect(myStatus(row({ auction_status: "cancelled", expires_at: earlier }), now)).toBe("removed");
  });

  it("counts match the tabs and leave removed listings out of the total", () => {
    const c = statusCounts([row({}), row({ visibility: "draft" }), row({ expires_at: earlier }), row({ auction_status: "cancelled" })], now);
    expect(c).toMatchObject({ active: 1, draft: 1, expired: 1, removed: 1, all: 3 });
  });

  it("never offers pause, renew or delete on a listing with bids, an accepted offer or a sale", () => {
    const bid = row({ is_auction: true, listing_type: "auction", starting_bid: 5, current_bid: 8, top_bidder_id: "b", auction_ends_at: later, price: null, buy_now_price: null });
    expect(myActions(bid, now)).toMatchObject({ pause: false, remove: false, renew: false, edit: true });
    for (const closed of [row({ closed_at: earlier, closed_by: "offer" }), row({ closed_at: earlier, closed_by: "buy_now" })])
      expect(myActions(closed, now)).toMatchObject({ edit: false, pause: false, remove: false, renew: false, resume: false, publish: false });
    expect(myActions(row({}), now)).toMatchObject({ edit: true, pause: true, remove: true, share: true });
    expect(myActions(row({ expires_at: earlier }), now).renew).toBe(true);
    expect(myActions(row({ visibility: "draft" }), now)).toMatchObject({ publish: true, share: false });
  });

  it("shows only the selling methods that are switched on", () => {
    expect(saleMethods(row({ accepts_offers: true }))).toEqual(["buy_now", "offer"]);
    expect(saleMethods(row({ price: null, buy_now_price: null, listing_type: "offer", accepts_offers: true }))).toEqual(["offer"]);
  });

  it("filters by title, category by meaning, method and fulfillment, and sorts by price", () => {
    const items = [row({ id: "a", title: "Dragonite", price: 107.48 }), row({ id: "b", title: "Drill", department: "tools", category: "tools", price: 40, product_details: { type: "Power Tools" } }), row({ id: "c", title: "Jolteon", price: null, buy_now_price: null, listing_type: "offer", accepts_offers: true })];
    const ship = () => "shipping" as const;
    expect(filterMyListings(items, { ...all, q: "drag" }, ship, now).map((l) => l.id)).toEqual(["a"]);
    expect(filterMyListings(items, { ...all, department: "collectibles", sub: "pokemon" }, ship, now).map((l) => l.id).sort()).toEqual(["a", "c"]);
    expect(filterMyListings(items, { ...all, method: "offer" }, ship, now).map((l) => l.id)).toEqual(["c"]);
    expect(filterMyListings(items, { ...all, fulfillment: "pickup" }, ship, now)).toEqual([]);
    expect(filterMyListings(items, { ...all, sort: "price_desc" }, ship, now).map((l) => l.id)).toEqual(["a", "b", "c"]);
  });
});
