import { describe, expect, it } from "vitest";
import { badgeOf, badgeText, destinationBadge, destinationCount, memberAttentionItems, memberCaughtUp, parentCount, sumCounts } from "@/lib/memberAttention";

describe("badges show the real number, disappear at zero and never pass an unknown count off as zero", () => {
  it("shows nothing for zero or a count that does not apply", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(undefined)).toBeNull();
  });
  it("shows a dash when the count could not be read", () => expect(badgeText(null)).toBe("—"));
  it("shows the actual number, and 99+ above 99", () => {
    expect(badgeText(7)).toBe("7");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
  });
});

describe("a parent adds its sections without counting a record twice", () => {
  const counts = { cart: 2, payment: 1, buyerDisputes: 1, buyerOffers: 3, receivedOffers: 0, trades: 4, toShip: 5, sellerOffers: 2, sellerDisputes: 0, notices: 9 };
  it("gives each destination its own records", () => {
    expect(destinationCount(counts, "/orders")).toBe(2);
    expect(destinationCount(counts, "/store")).toBe(7);
    expect(destinationCount(counts, "/offers")).toBe(3);
    expect(destinationCount(counts, "/vault")).toBeUndefined();
  });
  it("adds the sections once, even when a destination is listed twice", () => {
    expect(parentCount(counts, ["/cart", "/orders", "/store", "/orders", "/store"])).toBe(2 + 2 + 7);
    expect(parentCount(counts, ["/orders"], [6])).toBe(8);
  });
  it("is unknown when one section could not be read, and skips sections that do not apply", () => {
    expect(parentCount({ ...counts, toShip: null }, ["/cart", "/store"])).toBeNull();
    expect(parentCount({ cart: 2 }, ["/cart", "/store"], [undefined])).toBe(2);
    expect(sumCounts([undefined, undefined])).toBeUndefined();
    expect(parentCount({ cart: 0, trades: 0 }, ["/cart", "/trades"])).toBe(0);
  });
  it("still shows known work as 'at least' when another part could not be read, and a dash when nothing is known", () => {
    expect(badgeOf([5, null, 2])).toEqual({ count: 7, atLeast: true });
    expect(badgeText(7, true)).toBe("7+");
    expect(badgeOf([0, null])).toEqual({ count: null, atLeast: false });
    expect(badgeOf([3, undefined])).toEqual({ count: 3, atLeast: false });
    expect(destinationBadge({ payment: 1, buyerDisputes: null }, "/orders")).toEqual({ count: 1, atLeast: true });
  });
});

describe("Needs Your Attention for members", () => {
  it("puts urgent work first, leaves out zeros and keeps unreadable queues listed last", () => {
    const items = memberAttentionItems({ cart: 5, payment: 1, trades: 0, buyerOffers: null, toShip: 2, notices: 3 });
    expect(items.map((i) => i.key)).toEqual(["toShip", "payment", "cart", "notices", "buyerOffers"]);
    expect(memberAttentionItems({ notices: 40, trades: 1 }).map((i) => i.key)).toEqual(["trades", "notices"]);
    expect(items.at(-1)?.count).toBeNull();
  });
  it("opens the matching filtered records", () => {
    const [pay] = memberAttentionItems({ payment: 1 });
    expect(pay).toMatchObject({ to: "/orders", search: { section: "payment" } });
    const [ship] = memberAttentionItems({ toShip: 1 });
    expect(ship).toMatchObject({ to: "/store/manage/$section", params: { section: "orders" }, search: { tab: "to_ship" } });
  });
  it("keeps a section's panel to that section's own queues", () => {
    expect(memberAttentionItems({ cart: 5, trades: 2, toShip: 9 }, ["trades"]).map((i) => i.key)).toEqual(["trades"]);
  });
  it("says caught up only when every count was read and is zero", () => {
    expect(memberCaughtUp({ cart: 0, payment: 0 })).toBe(true);
    expect(memberCaughtUp({ cart: 0, payment: null })).toBe(false);
    expect(memberCaughtUp({})).toBe(false);
    expect(memberCaughtUp({ cart: 3, trades: 0 }, ["trades"])).toBe(true);
  });
});
