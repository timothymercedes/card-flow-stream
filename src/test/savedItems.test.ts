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
