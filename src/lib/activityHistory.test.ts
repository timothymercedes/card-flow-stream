import { describe, expect, it } from "vitest";
import { EMPTY_HISTORY, MAX_VIEWED, addViewed, clearViewed, normalizeHistory, removeViewed, setTracking } from "./activityHistory";

const item = (id: string) => ({ kind: "product" as const, id, title: `Item ${id}`, image: "https://x.test/a.jpg" });

describe("Your Activity history", () => {
  it("keeps the newest view first and never lists one item twice", () => {
    let h = addViewed(EMPTY_HISTORY, item("a"), 1);
    h = addViewed(h, item("b"), 2);
    h = addViewed(h, item("a"), 3);
    expect(h.viewed.map((v) => v.id)).toEqual(["a", "b"]);
  });
  it("keeps a product and a store with the same id apart, and caps the list", () => {
    let h = addViewed(EMPTY_HISTORY, item("a"), 1);
    h = addViewed(h, { kind: "store", id: "a", title: "Store", image: null }, 2);
    expect(h.viewed).toHaveLength(2);
    for (let i = 0; i < MAX_VIEWED + 10; i++) h = addViewed(h, item(`n${i}`), 10 + i);
    expect(h.viewed).toHaveLength(MAX_VIEWED);
  });
  it("removes one entry or the complete history", () => {
    let h = addViewed(addViewed(EMPTY_HISTORY, item("a"), 1), item("b"), 2);
    expect(removeViewed(h, "product", "a").viewed.map((v) => v.id)).toEqual(["b"]);
    h = clearViewed(h);
    expect(h.viewed).toEqual([]);
  });
  it("records nothing while history is switched off, and switching it off erases what was kept", () => {
    const kept = addViewed(EMPTY_HISTORY, item("a"), 1);
    const off = setTracking(kept, false);
    expect(off).toEqual({ tracking: false, viewed: [] });
    expect(addViewed(off, item("b"), 2).viewed).toEqual([]);
    expect(addViewed(setTracking(off, true), item("b"), 3).viewed).toHaveLength(1);
  });
  it("drops damaged saved data instead of failing", () => {
    expect(normalizeHistory("nonsense")).toEqual(EMPTY_HISTORY);
    const h = normalizeHistory({ viewed: [{ kind: "trade", id: "x", title: "t", at: 1 }, { kind: "product", id: "ok", title: "Fine", image: "javascript:alert(1)", at: 2 }, null] });
    expect(h.viewed).toEqual([{ kind: "product", id: "ok", title: "Fine", image: null, at: 2 }]);
  });
});
