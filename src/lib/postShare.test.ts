import { describe, expect, it } from "vitest";
import { applyRepostChoice, parseSharedPostLink, postSharePath, postShareUrl, shareExcerpt, sharedPostMessage, SHARE_STATE_OFF } from "./postShare";

const ID = "3f2a9c1e-7b4d-4e2a-9c1f-0a1b2c3d4e5f";

describe("post sharing", () => {
  it("gives every post one stable link that carries nothing but the post reference", () => {
    expect(postSharePath("feed", ID)).toBe(`/post/feed/${ID}`);
    expect(postSharePath("personal", ID)).toBe(`/post/profile/${ID}`);
    expect(postShareUrl("feed", ID)).toBe(`https://pullbidlive.com/post/feed/${ID}`);
    expect(postShareUrl("feed", ID, "http://localhost:8080/")).toBe(`http://localhost:8080/post/feed/${ID}`);
  });
  it("stores only the link in a message, never the author, caption or picture", () => {
    const text = sharedPostMessage(postShareUrl("personal", ID));
    expect(text).toBe(`Shared a post with you\nhttps://pullbidlive.com/post/profile/${ID}`);
    expect(parseSharedPostLink(text)).toEqual({ source: "personal", postId: ID });
  });
  it("turns only PullBid post links into a post card", () => {
    expect(parseSharedPostLink(`look https://www.pullbidlive.com/post/feed/${ID} !`)).toEqual({ source: "feed", postId: ID });
    expect(parseSharedPostLink(`https://evil.example/post/feed/${ID}`)).toBeNull();
    expect(parseSharedPostLink(`https://pullbidlive.com.evil.example/post/feed/${ID}`)).toBeNull();
    expect(parseSharedPostLink(`http://localhost:8080/post/feed/${ID}`)).toBeNull();
    expect(parseSharedPostLink(`http://localhost:8080/post/feed/${ID}`, "localhost:8080")).toEqual({ source: "feed", postId: ID });
    expect(parseSharedPostLink(`https://pullbidlive.com/post/story/${ID}`)).toBeNull();
    expect(parseSharedPostLink(`https://pullbidlive.com/post/feed/${ID}abc`)).toBeNull();
    expect(parseSharedPostLink("hello")).toBeNull();
  });
  it("counts one repost per member and never goes below zero", () => {
    const start = { repostEnabled: true, reposted: false, repostCount: 4 };
    const on = applyRepostChoice(start, true);
    expect(on).toEqual({ repostEnabled: true, reposted: true, repostCount: 5 });
    expect(applyRepostChoice(on, true)).toBe(on);
    expect(applyRepostChoice(on, false)).toEqual(start);
    expect(applyRepostChoice({ repostEnabled: true, reposted: true, repostCount: 0 }, false).repostCount).toBe(0);
  });
  it("offers no repost while reposting is not turned on", () => {
    expect(applyRepostChoice(SHARE_STATE_OFF, true)).toBe(SHARE_STATE_OFF);
  });
  it("shortens long captions for the card", () => {
    expect(shareExcerpt("  a  b\n c ")).toBe("a b c");
    expect(shareExcerpt("x".repeat(200), 20)).toHaveLength(20);
    expect(shareExcerpt(null)).toBe("");
  });
});
