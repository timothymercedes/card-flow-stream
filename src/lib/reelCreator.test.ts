import { describe, expect, it } from "vitest";
import { canWatchRating, composeReelCaption, effectiveReelAudience, looksLikeVideo, parseHashtags, reelBeginInput, reelDraft, reelDraftProblems, reelExtension, reelFileProblem, reelObjectPath, reelRatingFromPath } from "./reelCreator";
import { reelCategoryKeys } from "./reels";
import { backFallback } from "./backNavigation";

const mp4 = { type: "video/mp4", size: 5_000_000 };
const ready = { caption: "First pull of the day", hashtags: ["pulls"], categories: ["comedy"], rating: "pg13" as const };

describe("Add Reel rules", () => {
  it("accepts MP4, MOV (phone recordings) and WebM up to 20 MB and explains every refusal", () => {
    expect(reelFileProblem({ type: "video/quicktime", size: 10 })).toBeNull();
    expect(reelExtension("video/quicktime")).toBe("mov");
    expect(reelFileProblem(mp4)).toBeNull();
    expect(reelFileProblem({ type: "video/webm;codecs=vp9", size: 1 })).toBeNull();
    expect(reelFileProblem(null)).toMatch(/Choose or record/);
    expect(reelFileProblem({ type: "video/x-msvideo", size: 10 })).toMatch(/MP4, MOV or WebM/);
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
    expect(reelBeginInput.safeParse({ ...base, extension: "avi" }).success).toBe(false);
    expect(reelBeginInput.safeParse({ ...base, user_id: "x" }).success).toBe(false);
  });
  it("keeps the chosen rating with the stored video, where it cannot be edited", () => {
    const id = "7f1f2c0e-6c1e-4d9b-9a53-0d3d9d2b8a11";
    expect(reelObjectPath("user-1", { draft_id: id, rating: "r", extension: "mp4" })).toBe(`user-1/reel-r-${id}.mp4`);
    expect(reelRatingFromPath(`user-1/reel-r-${id}.mp4`)).toBe("r");
    expect(reelRatingFromPath(`user-1/reel-pg13-${id}.mov`)).toBe("pg13");
    expect(reelRatingFromPath(`user-1/${id}.mp4`)).toBeNull();
    expect(reelRatingFromPath(`user-1/reel-pg13-${id}.mp4.exe`)).toBeNull();
  });
  it("shows PG-13 to the chosen audience, and R or unrated videos only to their creator and verified adults", () => {
    expect(canWatchRating("pg13", { owner: false, adult: false })).toBe(true);
    expect(canWatchRating("r", { owner: false, adult: false })).toBe(false);
    expect(canWatchRating("r", { owner: false, adult: true })).toBe(true);
    expect(canWatchRating("r", { owner: true, adult: false })).toBe(true);
    expect(canWatchRating(null, { owner: false, adult: false })).toBe(false);
  });
  it("accepts only real video files of the named kind", () => {
    const bytes = (...n: number[]) => new Uint8Array([...n, ...new Array(16).fill(0)]);
    const mp4 = bytes(0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70), webm = bytes(0x1a, 0x45, 0xdf, 0xa3), moov = bytes(0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76), text = bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 0);
    expect(looksLikeVideo(mp4, "mp4")).toBe(true);
    expect(looksLikeVideo(mp4, "mov")).toBe(true);
    expect(looksLikeVideo(moov, "mov")).toBe(true);
    expect(looksLikeVideo(moov, "mp4")).toBe(false);
    expect(looksLikeVideo(webm, "webm")).toBe(true);
    expect(looksLikeVideo(mp4, "webm")).toBe(false);
    expect(looksLikeVideo(text, "mp4")).toBe(false);
  });
  it("never shows a Reel more widely than its creator's profile", () => {
    expect(effectiveReelAudience("public", "public")).toBe("public");
    expect(effectiveReelAudience("public", "followers")).toBe("followers");
    expect(effectiveReelAudience("friends", "public")).toBe("friends");
    expect(effectiveReelAudience("public", "only_me")).toBe("only_me");
    expect(effectiveReelAudience("public", "unknown")).toBe("only_me");
  });
  it("sends Back from the Add Reel screen to Reels", () => {
    expect(backFallback("/reels/new")).toBe("/reels");
    expect(backFallback("/reels")).toBe("/feed");
  });
});
