import { describe, expect, it } from "vitest";
import { rankLiveShows, showTier } from "./liveShowRanking";

const now = Date.parse("2026-12-10T00:00:00Z");
const at = (min: number) => new Date(now + min * 60_000).toISOString();
describe("live show order", () => {
  it("puts running paid promotions first, then free promotions, then the rest", () => {
    const shows = [
      { id: "organic" }, { id: "free", free_promotion_until: at(30) }, { id: "paid", promotion_active_until: at(30) },
    ];
    expect(rankLiveShows(shows, now).map((s) => s.id)).toEqual(["paid", "free", "organic"]);
  });
  it("an ended promotion ranks nothing, whatever was paid before", () => {
    expect(showTier({ id: "x", promotion_active_until: at(-1) }, now)).toBe("organic");
    const shows = [{ id: "ended", promotion_active_until: at(-5) }, { id: "plain" }];
    expect(rankLiveShows(shows, now).map((s) => s.id)).toEqual(["ended", "plain"]);
  });
  it("inside a level the promotion that ends soonest comes first", () => {
    const shows = [{ id: "late", promotion_active_until: at(60) }, { id: "soon", promotion_active_until: at(5) }];
    expect(rankLiveShows(shows, now).map((s) => s.id)).toEqual(["soon", "late"]);
  });
  it("unpromoted shows follow the caller's order and never pass a promoted show", () => {
    const viewers: Record<string, number> = { a: 1, b: 90, p: 0 };
    const shows = [{ id: "a" }, { id: "b" }, { id: "p", promotion_active_until: at(10) }];
    expect(rankLiveShows(shows, now, (x, y) => (viewers[y.id] ?? 0) - (viewers[x.id] ?? 0)).map((s) => s.id)).toEqual(["p", "b", "a"]);
  });
});
