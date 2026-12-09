import { savedBazaarStatus, savedListingStatus, savedVaultStatus } from "@/lib/savedItems";
import { describe, expect, it } from "vitest";
import { savedIds, savedItemLink, TAB_SOURCE, SAVE_BUTTON_SOURCES } from "@/lib/savedItems";

describe("Saved Center private bookmarks", () => {
  it("covers the six divisions that had no saved records", () => {
    expect(Object.values(TAB_SOURCE).sort()).toEqual(["bazaar", "hub", "post", "reel", "trade", "vault"]);
  });
  it("opens each saved item on its own page, which applies that division's access rules", () => {
    expect(savedItemLink("bazaar", "abc")).toEqual({ to: "/bazaar/products/$id", params: { id: "abc" } });
    expect(savedItemLink("reel", "r1")).toEqual({ to: "/reels", search: { reel: "r1" } });
    expect(savedItemLink("post", "p1")).toEqual({ to: "/feed", hash: "post-p1" });
    expect(savedItemLink("vault", "v1")).toBeNull();
    // The exact saved item inside its owner's public Vault, never just the owner's collection.
    expect(savedItemLink("vault", "v1", { id: "u1", username: "ana" })).toEqual({ to: "/vault/discover", search: { owner: "ana", item: "v1" } });
    expect(savedItemLink("vault", "v1", { id: "u1", username: null })).toBeNull();
    expect(savedItemLink("trade", "v1", { id: "u1", username: null })).toEqual({ to: "/trades", search: { to: "u1", card: "v1" } });
  });
  it("only offers a Save button where the saved item can be opened again", () => {
    for (const s of SAVE_BUTTON_SOURCES) expect(savedItemLink(s, "x", { id: "u1", username: "ana" })).not.toBeNull();
  });
  it("lists newest first without repeats, per division", () => {
    const rows = [
      { source: "reel" as const, item_id: "a", created_at: "2026-12-01T00:00:00Z" },
      { source: "reel" as const, item_id: "b", created_at: "2026-12-03T00:00:00Z" },
      { source: "reel" as const, item_id: "a", created_at: "2026-12-02T00:00:00Z" },
      { source: "post" as const, item_id: "p", created_at: "2026-12-04T00:00:00Z" },
    ];
    expect(savedIds(rows, "reel").map((r) => r.item_id)).toEqual(["b", "a"]);
    expect(savedIds(rows).map((r) => r.item_id)).toEqual(["p", "b", "a"]);
  });
});
describe("saved item price and availability", () => {
  it("shows the current price and what is left of a fixed-price product", () => {
    expect(savedListingStatus({ price: 12.5, quantity: 3, sold_count: 1 })).toEqual({ price: "$12.50", label: "2 available", tone: "ok" });
    expect(savedListingStatus({ buy_now_price: 4, quantity: 1, sold_count: 1 }).label).toBe("Sold out");
    expect(savedListingStatus({ price: 4, quantity: 2, sold_count: 0, closed_at: "2026-12-01T00:00:00Z" }).label).toBe("Sold out");
  });
  it("prices a product with options from its lowest option in stock", () => {
    const v = (price_cents: number, quantity: number, is_active = true) => ({ price_cents, quantity, is_active });
    expect(savedBazaarStatus([v(900, 0), v(1200, 4), v(1500, 2)])).toEqual({ price: "From $12.00", label: "In stock", tone: "ok" });
    expect(savedBazaarStatus([v(900, 0)])).toEqual({ price: "$9.00", label: "Sold out", tone: "muted" });
    expect(savedBazaarStatus([v(900, 5, false)]).label).toBe("Unavailable");
  });
  it("says how a Vault item can be had", () => {
    expect(savedVaultStatus({ askingCents: 2500 })).toEqual({ price: "$25.00", label: "For sale", tone: "ok" });
    expect(savedVaultStatus({ acceptsOffers: true }).label).toBe("Open to offers");
    expect(savedVaultStatus({ openForTrade: true }).label).toBe("Open for trade");
    expect(savedVaultStatus({}).label).toBe("On display — not for sale");
  });
});
