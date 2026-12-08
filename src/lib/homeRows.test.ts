import { describe, expect, it } from "vitest";
import { dropActiveDuplicates, mixTrending, originalPublication, recentlyAdded, sellingMethods } from "./homeRows";

const l = (id: string, sellerId: string) => ({ id, sellerId });

describe("Trending Marketplace row", () => {
  it("labels paid placements as promoted and leaves organic listings unlabelled", () => {
    const row = mixTrending([l("a", "s1"), l("b", "s2"), l("c", "s3")], [l("p", "s9")]);
    expect(row.find((r) => r.item.id === "p")?.promoted).toBe(true);
    expect(row.filter((r) => r.promoted)).toHaveLength(1);
    expect(row[0]).toEqual({ item: l("a", "s1"), promoted: false });
  });
  it("prevents one seller from dominating the section", () => {
    const row = mixTrending([l("a", "s1"), l("b", "s1"), l("c", "s1"), l("d", "s1"), l("e", "s2")], [l("p1", "s1"), l("p2", "s1")]);
    expect(row.filter((r) => r.item.sellerId === "s1")).toHaveLength(2);
    expect(row.filter((r) => r.promoted)).toHaveLength(1);
    expect(row.some((r) => r.item.id === "e")).toBe(true);
  });
  it("keeps places for organically trending listings when many promotions are running", () => {
    const promos = Array.from({ length: 8 }, (_, i) => l(`p${i}`, `ps${i}`));
    const row = mixTrending([l("a", "s1"), l("b", "s2"), l("c", "s3")], promos, { limit: 5 });
    expect(row.filter((r) => r.promoted)).toHaveLength(2);
    expect(row.filter((r) => !r.promoted)).toHaveLength(3);
  });
  it("rotates which promotions are shown so each gets a turn", () => {
    const promos = Array.from({ length: 6 }, (_, i) => l(`p${i}`, `ps${i}`));
    const shown = new Set<string>();
    for (let seed = 0; seed < 40; seed++) for (const r of mixTrending([], promos, { seed })) shown.add(r.item.id);
    expect([...shown].sort()).toEqual(promos.map((p) => p.id));
  });
  it("never shows the same listing twice", () => {
    const row = mixTrending([l("a", "s1"), l("p", "s2")], [l("p", "s2")]);
    expect(row.map((r) => r.item.id).sort()).toEqual(["a", "p"]);
  });
  it("shows nothing when nothing is trending or promoted", () => {
    expect(mixTrending([], [])).toEqual([]);
  });
});

describe("Marketplace recently added row", () => {
  it("orders by original publication date, newest first, whatever was edited later", () => {
    const rows = [
      { id: "old", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-08T22:00:00Z" },
      { id: "new", created_at: "2026-12-08T10:00:00Z", updated_at: "2026-12-08T10:00:00Z" },
      { id: "mid", created_at: "2026-12-05T00:00:00Z", updated_at: "2026-12-08T21:00:00Z" },
    ];
    expect(recentlyAdded(rows).map((r) => r.id)).toEqual(["new", "mid", "old"]);
  });
  it("names the ways a listing can be bought", () => {
    expect(sellingMethods({ price: 10, accepts_offers: true })).toEqual(["Buy Now", "Make Offer"]);
    expect(sellingMethods({ is_auction: true, buy_now_price: 50 })).toEqual(["Auction", "Buy Now"]);
    expect(sellingMethods({ listing_type: "auction" })).toEqual(["Auction"]);
  });
});

describe("cancel-and-repost protection for Recently Added", () => {
  const row = (id: string, created_at: string, extra: Partial<{ title: string; imageUrl: string; cancelled: boolean; sold: boolean; sellerId: string }> = {}) =>
    ({ id, sellerId: "s1", title: "Charizard Holo", imageUrl: "https://x/a.jpg", created_at, ...extra });
  it("keeps the first publication date when the same product was cancelled unsold and reposted", () => {
    const repost = row("new", "2026-12-08T10:00:00Z");
    expect(originalPublication(repost, [row("old", "2026-12-01T10:00:00Z", { cancelled: true }), row("older", "2026-11-25T10:00:00Z", { cancelled: true })])).toBe("2026-11-25T10:00:00Z");
  });
  it("treats a genuine restock as new", () => {
    expect(originalPublication(row("new", "2026-12-08T10:00:00Z"), [row("old", "2026-12-01T10:00:00Z", { sold: true })])).toBe("2026-12-08T10:00:00Z");
  });
  it("treats a different product, another seller or an old cancellation as new", () => {
    const fresh = row("new", "2026-12-08T10:00:00Z");
    expect(originalPublication(fresh, [row("a", "2026-12-01T10:00:00Z", { cancelled: true, title: "Blastoise Holo" })])).toBe(fresh.created_at);
    expect(originalPublication(fresh, [row("b", "2026-12-01T10:00:00Z", { cancelled: true, sellerId: "s2" })])).toBe(fresh.created_at);
    expect(originalPublication(fresh, [row("c", "2026-09-01T10:00:00Z", { cancelled: true })])).toBe(fresh.created_at);
  });
  it("shows identical listings from one seller once, as the earliest", () => {
    const rows = [row("b", "2026-12-08T10:00:00Z"), row("a", "2026-12-02T10:00:00Z"), row("c", "2026-12-08T11:00:00Z", { title: "Other" })];
    expect(dropActiveDuplicates(rows).map((r) => r.id)).toEqual(["a", "c"]);
  });
});

