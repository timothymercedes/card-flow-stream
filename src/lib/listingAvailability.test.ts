import { describe, expect, it } from "vitest";
import { availabilityNotice, keepBuyable, listingAvailability, listingBuyable } from "./listingAvailability";

const now = Date.parse("2026-12-08T22:00:00Z");
const open = { id: "a", visibility: "public", auction_status: "active", expires_at: "2026-12-30T00:00:00Z", closed_at: null, closed_by: null, closed_winner_id: null, quantity: 1, sold_count: 0 };

describe("listing availability", () => {
  it("an open listing with stock is available", () => {
    expect(listingAvailability(open, now)).toBe("available");
    expect(listingAvailability({ ...open, quantity: 5, sold_count: 4 }, now)).toBe("available");
  });
  it("a listing closed by an accepted offer is held, not buyable, even though its status still says active", () => {
    const held = { ...open, closed_at: "2026-12-07T16:12:20Z", closed_by: "offer", closed_winner_id: "buyer" };
    expect(listingAvailability(held, now)).toBe("reserved");
    expect(listingBuyable(held, now)).toBe(false);
    expect(availabilityNotice(held, "buyer", now)).toMatch(/held for you/);
    expect(availabilityNotice(held, "someone-else", now)).toMatch(/^Reserved — awaiting buyer payment/);
  });
  it("sold out, or closed by a purchase, auction or trade, is sold", () => {
    expect(listingAvailability({ ...open, sold_count: 1 }, now)).toBe("sold");
    expect(listingAvailability({ ...open, closed_at: "2026-12-07T00:00:00Z", closed_by: "offer", sold_count: 1 }, now)).toBe("sold");
    for (const by of ["buy_now", "auction", "trade"]) expect(listingAvailability({ ...open, closed_at: "2026-12-07T00:00:00Z", closed_by: by }, now)).toBe("sold");
  });
  it("cancelled, expired, hidden and missing listings are never buyable", () => {
    expect(listingAvailability({ ...open, auction_status: "cancelled" }, now)).toBe("cancelled");
    expect(listingAvailability({ ...open, expires_at: "2026-12-08T21:59:00Z" }, now)).toBe("expired");
    expect(listingAvailability({ ...open, visibility: "private" }, now)).toBe("unavailable");
    expect(listingAvailability({ ...open, auction_status: "draft" }, now)).toBe("unavailable");
    expect(listingAvailability(null, now)).toBe("unavailable");
  });
  it("search results keep only items a fresh read says are buyable", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const states = [open, { ...open, id: "b", closed_at: "2026-12-07T00:00:00Z", closed_by: "offer" }];
    expect(keepBuyable(items, states, now).map((i) => i.id)).toEqual(["a"]);
  });
});
