import { describe, it, expect } from "vitest";
import { MAX_FEED_VIDEO_BYTES, feedVideoFileProblem, feedVideoInput, feedVideoPath, feedVideoPathOwned, isFeedVideoUrl } from "./feedVideo";

const me = "11111111-2222-3333-4444-555555555555";
const file = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("feed video posts", () => {
  it("accepts MP4, MOV and WebM up to 20 MB and nothing else", () => {
    expect(feedVideoFileProblem({ type: "video/mp4", size: 5_000_000 })).toBeNull();
    expect(feedVideoFileProblem({ type: "video/quicktime", size: 5_000_000 })).toBeNull();
    expect(feedVideoFileProblem({ type: "video/webm;codecs=vp9", size: 5_000_000 })).toBeNull();
    expect(feedVideoFileProblem({ type: "video/mp4", size: MAX_FEED_VIDEO_BYTES + 1 })).toMatch(/20 MB/);
    expect(feedVideoFileProblem({ type: "image/gif", size: 10 })).toMatch(/MP4/);
    expect(feedVideoFileProblem({ type: "video/mp4", size: 0 })).toMatch(/empty/);
  });
  it("a member can only post a video from their own feed folder", () => {
    const path = feedVideoPath(me, file, "mp4");
    expect(feedVideoPathOwned(path, me)).toBe(true);
    expect(feedVideoPathOwned(path, "99999999-2222-3333-4444-555555555555")).toBe(false);
    expect(feedVideoPathOwned(`${me}/reel-pg13-${file}.mp4`, me)).toBe(false);
    expect(feedVideoPathOwned(`${me}/feed/../x/${file}.mp4`, me)).toBe(false);
    expect(feedVideoInput.safeParse({ path, caption: "hi", allowComments: true, poster: null }).success).toBe(true);
    expect(feedVideoInput.safeParse({ path: `${me}/feed/${file}.exe`, caption: "", allowComments: true, poster: null }).success).toBe(false);
  });
  it("tells a video post from a photo post by its address", () => {
    expect(isFeedVideoUrl(`https://x.example/storage/v1/object/public/avatars/${me}/feed/${file}.mp4`)).toBe(true);
    expect(isFeedVideoUrl(`https://x.example/storage/v1/object/public/avatars/${me}/feed/${file}.MOV?t=1`)).toBe(true);
    expect(isFeedVideoUrl(`https://x.example/storage/v1/object/public/avatars/${me}/feed/${file}.jpg`)).toBe(false);
    expect(isFeedVideoUrl(null)).toBe(false);
  });
});
