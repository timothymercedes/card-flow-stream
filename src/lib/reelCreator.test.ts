import { describe, expect, it } from "vitest";
import { composeReelCaption, parseHashtags, reelBeginInput, reelDraft, reelDraftProblems, reelFileProblem } from "./reelCreator";
import { reelCategoryKeys } from "./reels";
import { REEL_PUBLISHING_CLOSED, reelClosed, reelPublishingOpen } from "./reelPublish.server";
import { backFallback } from "./backNavigation";

const mp4 = { type: "video/mp4", size: 5_000_000 };
const ready = { caption: "First pull of the day", hashtags: ["pulls"], categories: ["comedy"], rating: "pg13" as const };

describe("Add Reel rules", () => {
  it("accepts MP4 and WebM up to 20 MB and explains every refusal", () => {
    expect(reelFileProblem(mp4)).toBeNull();
    expect(reelFileProblem({ type: "video/webm;codecs=vp9", size: 1 })).toBeNull();
    expect(reelFileProblem(null)).toMatch(/Choose or record/);
    expect(reelFileProblem({ type: "video/quicktime", size: 10 })).toMatch(/MP4 or WebM/);
    expect(reelFileProblem({ type: "video/mp4", size: 20 * 1024 * 1024 + 1 })).toMatch(/20 MB/);
    expect(reelFileProblem({ type: "video/mp4", size: 0 })).toMatch(/empty/);
  });
  it("requires a PG-13 or R rating before publishing", () => {
    expect(reelDraftProblems(ready, mp4)).toEqual([]);
    expect(reelDraftProblems({ ...ready, rating: null }, mp4)).toEqual(["Choose a content rating: PG-13 or R."]);
    expect(reelDraft.safeParse({ ...ready, audience: "public", allow_comments: true, rating: "nc17" }).success).toBe(false);
    expect(reelDraft.safeParse({ ...ready, audience: "public", allow_comments: true }).success).toBe(true);
  });
  it("requires one to three categories and something to find the Reel by", () => {
    expect(reelDraftProblems({ ...ready, categories: [] }, mp4)).toEqual(["Pick at least one category."]);
    expect(reelDraftProblems({ ...ready, categories: ["comedy", "music", "news", "politics"] }, mp4)).toEqual(["Pick up to 3 categories."]);
    expect(reelDraftProblems({ ...ready, caption: " ", hashtags: [] }, mp4)).toEqual(["Add a caption or a hashtag so people can find your Reel."]);
    expect(reelDraft.safeParse({ ...ready, categories: ["not-a-category"], audience: "public", allow_comments: true }).success).toBe(false);
  });
  it("cleans hashtags: lower-case, no repeats, at most ten", () => {
    expect(parseHashtags("#Pokemon, pulls  #pulls ##Big_Hit! a")).toEqual(["pokemon", "pulls", "big_hit"]);
    expect(parseHashtags(Array.from({ length: 14 }, (_, i) => `tag${i}`).join(" "))).toHaveLength(10);
  });
  it("saves one caption that puts the Reel in every chosen category, without repeating a hashtag", () => {
    const caption = composeReelCaption({ caption: "Debate night #news", hashtags: ["debate", "news"], categories: ["news", "politics"] });
    expect(caption).toBe("Debate night #news\n#politics #debate");
    expect(reelCategoryKeys(caption).sort()).toEqual(["news", "politics"]);
    expect(composeReelCaption({ caption: "", hashtags: ["mine"], categories: ["other"] })).toBe("#mine");
  });
  it("starts a Reel only with a retry-safe draft id and a supported file type", () => {
    const base = { ...ready, audience: "followers", allow_comments: false, draft_id: "7f1f2c0e-6c1e-4d9b-9a53-0d3d9d2b8a11", extension: "mp4" };
    expect(reelBeginInput.safeParse(base).success).toBe(true);
    expect(reelBeginInput.safeParse({ ...base, draft_id: "nope" }).success).toBe(false);
    expect(reelBeginInput.safeParse({ ...base, extension: "mov" }).success).toBe(false);
    expect(reelBeginInput.safeParse({ ...base, user_id: "x" }).success).toBe(false);
  });
  it("keeps publishing closed on the server until ratings and review are approved", () => {
    expect(reelPublishingOpen()).toBe(false);
    expect(reelClosed()).toEqual({ ok: false, reason: REEL_PUBLISHING_CLOSED });
  });
  it("sends Back from the Add Reel screen to Reels", () => {
    expect(backFallback("/reels/new")).toBe("/reels");
    expect(backFallback("/reels")).toBe("/feed");
  });
});
