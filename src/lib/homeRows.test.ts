import { describe, expect, it } from "vitest";
import { dropActiveDuplicates, mixTrending, originalPublication, recentlyAdded, sellingMethods , boostAnnouncementText, groupBySeller, promotedOrder } from "./homeRows";

const l = (id: string, sellerId: string) => ({ id, sellerId });

describe("Trending Marketplace priority", () => {
  const tiers = (row: Array<{ tier: string }>) => row.map((r) => r.tier);
  it("paid promotions come first, free promotions next, organic listings fill the rest", () => {
    for (let seed = 0; seed < 25; seed++) {
      const row = mixTrending([l("o1", "s1"), l("o2", "s2")], [l("p1", "s3"), l("p2", "s4")], [l("f1", "s5"), l("f2", "s6")], { seed });
      expect(tiers(row)).toEqual(["paid", "paid", "free", "free", "organic", "organic"]);
    }
  });
  it("a free promotion or organic listing never outranks a paid promotion, even when places run out", () => {
    const paid = Array.from({ length: 4 }, (_, i) => l(`p${i}`, `ps${i}`));
    const row = mixTrending([l("o1", "s1")], paid, [l("f1", "s5"), l("f2", "s6")], { limit: 5 });
    expect(tiers(row)).toEqual(["paid", "paid", "paid", "paid", "free"]);
  });
  it("promotions need no engagement; organic places come only from the engagement list", () => {
    expect(tiers(mixTrending([], [l("p", "s1")], [l("f", "s2")]))).toEqual(["paid", "free"]);
  });
  it("labels every promotion as promoted and leaves organic listings unlabelled", () => {
    const row = mixTrending([l("a", "s1")], [l("p", "s8")], [l("f", "s9")]);
    expect(row.map((r) => r.promoted)).toEqual([true, true, false]);
  });
  it("rotates within a level so every promotion gets a turn when places are short", () => {
    const paid = Array.from({ length: 6 }, (_, i) => l(`p${i}`, `ps${i}`));
    const shown = new Set<string>(), first = new Set<string>();
    for (let seed = 0; seed < 60; seed++) { const row = mixTrending([], paid, [], { seed, limit: 2 }); row.forEach((r) => shown.add(r.item.id)); first.add(row[0]?.item.id ?? ""); }
    expect([...shown].sort()).toEqual(paid.map((p) => p.id));
    expect(first.size).toBeGreaterThan(1);
  });
  it("shows a listing once, at its highest level", () => {
    const row = mixTrending([l("x", "s1"), l("a", "s2")], [l("x", "s1")], [l("x", "s1"), l("f", "s3")]);
    expect(row.map((r) => `${r.item.id}:${r.tier}`)).toEqual(["x:paid", "f:free", "a:organic"]);
  });
  it("shows the same product from one seller once", () => {
    const row = mixTrending([{ ...l("b", "s1"), productKey: "k" }, l("c", "s2")], [{ ...l("a", "s1"), productKey: "k" }], []);
    expect(row.map((r) => r.item.id)).toEqual(["a", "c"]);
  });
  it("a listing whose promotion ended appears only if it earned an organic place", () => {
    expect(mixTrending([l("a", "s1")], [], []).map((r) => `${r.item.id}:${r.tier}`)).toEqual(["a:organic"]);
    expect(mixTrending([], [], [])).toEqual([]);
  });
  it("one seller cannot fill the organic places, and a promotion keeps its place", () => {
    const row = mixTrending([l("a", "s1"), l("b", "s1"), l("c", "s1"), l("e", "s2")], [l("p1", "s1"), l("p2", "s1")], []);
    expect(row.filter((r) => r.tier === "paid")).toHaveLength(2);
    expect(row.filter((r) => r.tier === "organic").map((r) => r.item.id)).toEqual(["e"]);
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


describe("grouped Trending Marketplace announcements", () => {
  it("puts paid promotions first and, inside each kind, the one ending soonest", () => {
    const paid = [{ id: "p-late", boost_ends_at: "2026-12-10T10:00:00Z" }, { id: "p-soon", boost_ends_at: "2026-12-09T20:00:00Z" }];
    const free = [{ id: "f-soon", boost_ends_at: "2026-12-09T19:00:00Z" }];
    expect(promotedOrder(paid, free).map((r) => r.id)).toEqual(["p-soon", "p-late", "f-soon"]);
  });
  it("gives each seller one announcement, placed by their best promotion", () => {
    const rows = [{ id: "a1", seller_id: "a" }, { id: "b1", seller_id: "b" }, { id: "a2", seller_id: "a" }];
    expect(groupBySeller(rows).map((g) => [g.sellerId, g.items.map((i) => i.id)])).toEqual([["a", ["a1", "a2"]], ["b", ["b1"]]]);
  });
  it("words one item and several items differently", () => {
    expect(boostAnnouncementText("@tim", 1)).toBe("@tim boosted an item. Check it out!");
    expect(boostAnnouncementText("@tim", 8)).toBe("@tim boosted 8 Marketplace items. Check them out!");
  });
});

import { promoCountdown, soonestEnd } from "./homeRows";
describe("promotion countdowns and expiry order", () => {
  const now = Date.parse("2026-12-09T20:00:00Z");
  const at = (ms: number) => new Date(now + ms).toISOString();
  it("shows the time left the way the owner specified", () => {
    expect(promoCountdown(at((2 * 3600 + 35 * 60) * 1000), now)).toBe("Ends in 2h 35m");
    expect(promoCountdown(at((45 * 60 + 12) * 1000), now)).toBe("Ends in 45m 12s");
    expect(promoCountdown(at((8 * 60 + 24) * 1000), now)).toBe("Ends in 8m 24s");
  });
  it("shows nothing once a promotion has run out", () => {
    expect(promoCountdown(at(0), now)).toBeNull();
    expect(promoCountdown(at(-1000), now)).toBeNull();
    expect(promoCountdown(null, now)).toBeNull();
  });
  it("puts the promotion that ends soonest first inside each level, paid before free", () => {
    const p = (id: string, ms: number): { id: string; sellerId: string; endsAt?: string } => ({ id, sellerId: id, endsAt: at(ms) });
    const row = mixTrending([{ id: "o", sellerId: "so" } as { id: string; sellerId: string; endsAt?: string }], [p("p-late", 9e6), p("p-soon", 6e5)], [p("f-late", 8e6), p("f-soon", 3e5)], { seed: 7 });
    expect(row.map((r) => r.item.id)).toEqual(["p-soon", "p-late", "f-soon", "f-late", "o"]);
  });
  it("finds the soonest running end and ignores ended ones", () => {
    expect(soonestEnd([at(-5), at(9000), at(4000), null], now)).toBe(at(4000));
    expect(soonestEnd([at(-5)], now)).toBeNull();
  });
});
