import { describe, expect, it } from "vitest";
import { activeFeaturedIds, FEATURED_POSTS, featuredFirst } from "@/lib/featuredPosts";

const list = [{ id: "team", until: "2027-01-04T02:32:00Z" }];
const during = Date.parse("2026-12-28T00:00:00Z"), after = Date.parse("2027-01-04T02:32:01Z");
const posts = [{ id: "a" }, { id: "team" }, { id: "b" }];

describe("featured post", () => {
  it("is first for the two weeks and keeps the others in order", () => {
    expect(featuredFirst(posts, (p) => p.id, during, list).map((p) => p.id)).toEqual(["team", "a", "b"]);
  });
  it("returns to its normal place when the time is up", () => {
    expect(featuredFirst(posts, (p) => p.id, after, list).map((p) => p.id)).toEqual(["a", "team", "b"]);
    expect(activeFeaturedIds(after, list)).toEqual([]);
  });
  it("never adds a post the viewer was not given", () => {
    expect(featuredFirst([{ id: "a" }], (p) => p.id, during, list).map((p) => p.id)).toEqual(["a"]);
  });
  it("the Owner's team picture runs for two weeks from the request", () => {
    expect(FEATURED_POSTS[0]?.until).toBe("2027-01-04T02:32:00Z");
  });
});
