import { describe, expect, it } from "vitest";
import { priceDropPercent, readFollowedStores, readStoreCards } from "./followingStores";

const id = "11111111-2222-3333-4444-555555555555";
const base = { id: "event:1", seller_id: id, username: "cardshop", shop_name: " Card Shop ", created_at: "2026-12-12T10:00:00Z" };

describe("Following Stores cards", () => {
  it("opens the exact listing, show, live room or store", () => {
    const cards = readStoreCards([
      { ...base, kind: "price_drop", href: `/market/${id}`, detail: { old_price: 20, new_price: "15" } },
      { ...base, kind: "live_show", href: `/shows/${id}`, detail: { scheduled_for: "2026-12-13T00:00:00Z" } },
      { ...base, kind: "live_show", href: `/live/${id}`, detail: { live: true } },
      { ...base, kind: "store_update", href: "/seller/cardshop", detail: { first: true } },
    ]);
    expect(cards.map(c => c.target.type)).toEqual(["listing", "show", "live", "store"]);
    expect(cards[0]).toMatchObject({ shopName: "Card Shop", oldPrice: 20, newPrice: 15 });
    expect(cards[3]!.firstPublication).toBe(true);
  });
  it("drops cards it cannot place instead of guessing", () => {
    expect(readStoreCards([
      { ...base, kind: "supplier_sync", href: `/market/${id}` },
      { ...base, kind: "price_drop", href: "https://elsewhere.example/x" },
      { ...base, username: "bad name", kind: "store_update", href: "/seller/x" },
      "nonsense",
    ])).toEqual([]);
  });
  it("shows only https pictures", () => {
    const [card] = readStoreCards([{ ...base, kind: "new_arrivals", href: "/seller/cardshop", item_count: 2, logo: "http://plain/logo.png", image: "https://img/a.jpg",
      items: [{ id, title: "A", image: "javascript:alert(1)", price: 3 }, { id: "nope", title: "B" }] }]);
    expect(card).toMatchObject({ logo: null, image: "https://img/a.jpg", count: 2 });
    expect(card!.items).toEqual([{ id, title: "A", image: null, price: 3, auction: false, sold: false }]);
  });
  it("keeps sold items and Flex Live flags from the server", () => {
    const cards = readStoreCards([
      { ...base, kind: "new_arrivals", href: `/market/${id}`, item_count: 1, items: [{ id, title: "Jinbe", image: "https://img/j.jpg", price: 1, auction: false, sold: true }] },
      { ...base, kind: "price_drop", href: `/market/${id}`, detail: { old_price: 10, new_price: 8, sold: true } },
      { ...base, kind: "live_show", href: `/live/${id}`, detail: { live: true, flex: true } },
    ]);
    expect(cards[0]!.items[0]!.sold).toBe(true);
    expect(cards[1]!.sold).toBe(true);
    expect(cards[2]!).toMatchObject({ liveNow: true, flex: true });
  });
  it("reads alert choices with every alert on unless switched off", () => {
    const [store] = readFollowedStores([{ id, username: "cardshop", notify_price_drop: false }]);
    expect(store!.alerts).toMatchObject({ notify_on_live: true, notify_price_drop: false, notify_store_update: true });
  });
  it("reports a price drop only for a real reduction", () => {
    expect(priceDropPercent(20, 15)).toBe(25);
    expect(priceDropPercent(20, 20)).toBeNull();
    expect(priceDropPercent(null, 5)).toBeNull();
  });
});
