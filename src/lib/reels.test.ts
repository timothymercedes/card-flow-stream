import { describe, expect, it } from "vitest";
import { captionParts, reelsFromPosts } from "./reels";
import type { FeedProfilePost } from "./feedProfilePosts";

const post = (id: string, created_at: string, media: FeedProfilePost["media"]): FeedProfilePost => ({ id, user_id: "u-" + id, username: "name" + id, caption: "c", audience: "public", allow_comments: true, created_at, mine: false, media });

describe("reels", () => {
  it("shows only videos from posts the feed already allowed, newest first", () => {
    const reels = reelsFromPosts([
      post("a", "2026-12-01T00:00:00Z", [{ id: "m1", kind: "image" }]),
      post("b", "2026-12-02T00:00:00Z", [{ id: "m2", kind: "video" }, { id: "m3", kind: "image" }]),
      post("c", "2026-12-03T00:00:00Z", [{ id: "m4", kind: "video" }]),
    ]);
    expect(reels.map((r) => r.mediaId)).toEqual(["m4", "m2"]);
    expect(reelsFromPosts([])).toEqual([]);
  });
  it("links hashtags but not the middle of a word", () => {
    expect(captionParts("Big pull #Charizard today a#b")).toEqual([{ text: "Big pull " }, { text: "#Charizard", tag: "charizard" }, { text: " today a#b" }]);
  });
});
