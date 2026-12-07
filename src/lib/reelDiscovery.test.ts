import { describe, expect, it } from "vitest";
import { exploreFeed, followingFeed, forYouFeed, mergeReelPages, reelCategoryKeys, reelsInTopic, searchReels, trendingTopics, type Reel } from "./reels";
import { OTHER_CATEGORY, REEL_CATEGORY_GROUPS, REEL_CATEGORY_LIST, categoryHashtag, isSensitiveCategory } from "./reelCategories";
import { interestStorageKey, normalizeInterests, readInterests, toggleInterest, writeInterests } from "./reelInterests";

const reel = (id: string, userId: string, caption: string, day: number, mine = false): Reel => ({ id, mediaId: "m" + id, postId: "p" + id, userId, username: "user" + userId, caption, createdAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`, mine, allowComments: true });
const reels = [
  reel("1", "a", "Debate night #politics", 1), reel("2", "b", "Sunday service #christianity #music", 2),
  reel("3", "c", "Big pull #pokemon #unboxing", 3), reel("4", "a", "Stand-up set #comedy", 4),
  reel("5", "d", "No tags here", 5), reel("6", "me", "My own #travel reel", 6, true),
];
const ids = (list: Reel[]) => list.map((r) => r.id);

describe("Reel categories", () => {
  it("covers the eight requested groups and an Other category", () => {
    expect(REEL_CATEGORY_GROUPS.map((g) => g.label)).toEqual(["Politics and Current Events", "Religion and Spirituality", "Entertainment and Culture", "Lifestyle", "Education and Knowledge", "Business and Finance", "Collectibles and Trading Cards"]);
    expect(OTHER_CATEGORY.label).toBe("Other");
    for (const label of ["Politics", "World Affairs", "Islam", "Judaism", "Other Faiths", "Movies and Television", "Food and Cooking", "How-To and Tutorials", "Real Estate", "Yu-Gi-Oh!", "Magic: The Gathering", "Seller Spotlights", "Other Collectibles"]) expect(REEL_CATEGORY_LIST.some((c) => c.label === label)).toBe(true);
  });
  it("keeps every category key and hashtag unique so a new category cannot shadow another", () => {
    const keys = REEL_CATEGORY_LIST.map((c) => c.key), tags = REEL_CATEGORY_LIST.flatMap((c) => c.tags);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(tags).size).toBe(tags.length);
    for (const c of REEL_CATEGORY_LIST) expect(reelCategoryKeys(`x ${categoryHashtag(c.key)}`)).toEqual([c.key]);
  });
  it("lets one reel belong to several categories", () => {
    expect(reelCategoryKeys("Sunday service #christianity #music").sort()).toEqual(["christianity", "music"]);
    expect(ids(reelsInTopic(reels, "music"))).toEqual(["2"]);
    expect(ids(reelsInTopic(reels, "christianity"))).toEqual(["2"]);
    expect(ids(reelsInTopic(reels, "other"))).toEqual(["5"]);
  });
});

describe("Reel feeds", () => {
  it("For You puts chosen interests first, then followed creators, then everything else", () => {
    const feed = forYouFeed(reels, { interests: ["pokemon", "comedy"], following: ["b"], seed: 7 });
    expect(feed.slice(0, 2).map((r) => [r.id, r.reason])).toEqual([["4", "interest"], ["3", "interest"]]);
    expect(feed[2]).toMatchObject({ id: "2", reason: "following" });
    expect(feed.slice(3).every((r) => r.reason === "discover")).toBe(true);
  });
  it("For You never runs empty and never repeats a reel when interests match nothing", () => {
    const feed = forYouFeed(reels, { interests: ["real-estate"], following: [], seed: 3 });
    expect(feed).toHaveLength(reels.length);
    expect(new Set(ids(feed)).size).toBe(reels.length);
  });
  it("uses random order only for the fallback group, and the same order for the same day", () => {
    const a = forYouFeed(reels, { interests: [], following: [], seed: 11 }), b = forYouFeed(reels, { interests: [], following: [], seed: 11 });
    expect(ids(a)).toEqual(ids(b));
    expect(ids(forYouFeed(reels, { interests: ["politics"], following: [], seed: 1 }))[0]).toBe("1");
  });
  it("shows reels not yet watched before ones already watched", () => {
    const feed = forYouFeed(reels, { interests: ["pokemon", "comedy"], following: [], seen: new Set(["4"]), seed: 7 });
    expect(ids(feed).slice(0, 2)).toEqual(["3", "4"]);
  });
  it("Following shows only followed creators, newest first", () => {
    expect(ids(followingFeed(reels, ["a", "c"]))).toEqual(["4", "3", "1"]);
    expect(followingFeed(reels, [])).toEqual([]);
  });
  it("Explore leads with creators not followed, one creator at a time, then falls back to the rest", () => {
    const feed = exploreFeed(reels, ["b"]);
    expect(ids(feed)).toEqual(["5", "4", "3", "1", "6", "2"]);
  });
  it("search matches creator, caption, hashtag and category name", () => {
    expect(ids(searchReels(reels, "usera"))).toEqual(["4", "1"]);
    expect(ids(searchReels(reels, "#pokemon"))).toEqual(["3"]);
    expect(ids(searchReels(reels, "Pokémon"))).toEqual(["3"]);
    expect(ids(searchReels(reels, "stand-up"))).toEqual(["4"]);
    expect(searchReels(reels, "   ")).toEqual([]);
    expect(searchReels(reels, "zzz")).toEqual([]);
  });
  it("ranks trending topics by how many different creators use them", () => {
    const more = [...reels, reel("7", "e", "again #comedy", 6), reel("8", "a", "more #politics", 6)];
    expect(trendingTopics(more, Date.parse("2026-12-07T00:00:00Z")).slice(0, 2).map((t) => t.tag)).toEqual(["comedy", "politics"]);
  });
  it("keeps each reel once when pages overlap", () => {
    expect(ids(mergeReelPages([[reels[0]!, reels[1]!], [reels[1]!, reels[2]!]]))).toEqual(["1", "2", "3"]);
  });
});

describe("Reel interests", () => {
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
  it("are optional, changeable and limited to real categories", () => {
    expect(normalizeInterests(["politics", "nope", "politics", 4])).toEqual(["politics"]);
    expect(toggleInterest([], "islam")).toEqual(["islam"]);
    expect(toggleInterest(["islam", "music"], "islam")).toEqual(["music"]);
    expect(toggleInterest(["music"], "unknown")).toEqual(["music"]);
  });
  it("marks politics and religion as sensitive", () => {
    expect(isSensitiveCategory("politics")).toBe(true);
    expect(isSensitiveCategory("judaism")).toBe(true);
    expect(isSensitiveCategory("comedy")).toBe(false);
  });
  it("are kept per account on the device and never mix between members", () => {
    const store = memory();
    writeInterests(store, "alice", ["politics", "comedy"]);
    expect(readInterests(store, "alice")).toEqual(["politics", "comedy"]);
    expect(readInterests(store, "bob")).toEqual([]);
    expect(interestStorageKey("alice")).not.toBe(interestStorageKey("bob"));
    writeInterests(store, "alice", []);
    expect(store.m.size).toBe(0);
  });
  it("survive damaged saved data", () => {
    const store = memory(); store.setItem(interestStorageKey("alice"), "{not json");
    expect(readInterests(store, "alice")).toEqual([]);
  });
});
