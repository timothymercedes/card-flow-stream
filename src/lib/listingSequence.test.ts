import { describe, expect, it } from "vitest";
import { buildSequence, extendSequence, nearbyIds, sequencePlace, stepTo, swipeDirection } from "./listingSequence";

const ids = ["a", "b", "c", "d", "e"];

describe("previous and next listing", () => {
  it("shows the position in the list the buyer was browsing", () => {
    const seq = buildSequence(ids, 85, 40);
    expect(sequencePlace(seq, "c")).toEqual({ index: 2, position: 43, total: 85 });
    expect(sequencePlace(seq, "zzz")).toBeNull();
    expect(sequencePlace(null, "a")).toBeNull();
  });
  it("keeps the browsing order and lists a sponsored repeat once", () => {
    expect(buildSequence(["a", "b", "a", "c"], 3).ids).toEqual(["a", "b", "c"]);
  });
  it("steps over sold, removed and hidden listings", () => {
    const seq = buildSequence(ids, 5);
    const open = (id: string) => id !== "b" && id !== "d";
    expect(stepTo(seq, 0, 1, open)).toBe("c");
    expect(stepTo(seq, 4, -1, open)).toBe("c");
  });
  it("has no previous at the start and no next at the end", () => {
    const seq = buildSequence(ids, 5);
    expect(stepTo(seq, 0, -1, () => true)).toBeNull();
    expect(stepTo(seq, 4, 1, () => true)).toBeNull();
    expect(stepTo(seq, 3, 1, () => false)).toBeNull();
  });
  it("checks only the neighbours, never the listing itself", () => {
    const seq = buildSequence(ids, 5);
    expect(nearbyIds(seq, 2, 1)).toEqual(["b", "d"]);
    expect(nearbyIds(seq, 0, 2)).toEqual(["b", "c"]);
  });
  it("continues into the next page of the same search and ends at the true total", () => {
    const more = { q: "", department: "all", filters: {}, page: 2, seed: null };
    const seq = buildSequence(ids, 8, 0, more);
    expect(seq.more?.page).toBe(2);
    const grown = extendSequence(seq, ["e", "f", "g"], 5);
    expect(grown.ids).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(grown.more).toBeNull();
    expect(sequencePlace(grown, "g")).toEqual({ index: 6, position: 7, total: 7 });
    expect(buildSequence(ids, 5, 0, more).more).toBeNull();
  });
  it("treats only a long, flat, quick swipe as a change of listing", () => {
    expect(swipeDirection(-120, 10, 300)).toBe(1);
    expect(swipeDirection(120, -10, 300)).toBe(-1);
    expect(swipeDirection(-60, 0, 300)).toBeNull();
    expect(swipeDirection(-120, 80, 300)).toBeNull();
    expect(swipeDirection(-120, 0, 900)).toBeNull();
  });
});
