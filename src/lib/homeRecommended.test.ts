import { describe, expect, it } from "vitest";
import { mixRecommended, REC_KINDS, type RecItem, type RecKind } from "./homeRecommended";

const item = (kind: RecKind, id: string, topics: string[] = [], ownerId: string | null = `o-${id}`): RecItem => ({ id, kind, title: id, imageUrl: null, detail: null, ownerId, topics });

describe("Recommended For You across divisions", () => {
  it("draws from Marketplace, PB Store, PB Bazaar, Public Vault, Live Auctions, Flex Live and Reels", () => {
    const row = mixRecommended(REC_KINDS.flatMap((k) => [item(k, `${k}1`), item(k, `${k}2`)]), { limit: 7 });
    expect(row.map((r) => r.kind).sort()).toEqual([...REC_KINDS].sort());
  });
  it("puts the member's interests first", () => {
    const row = mixRecommended([item("marketplace", "m1", ["fashion"]), item("bazaar", "b1", ["tools"]), item("vault", "v1", ["pokemon"])], { interests: ["Pokemon"] });
    expect(row[0]?.id).toBe("v1");
  });
  it("never shows a topic the member excluded", () => {
    const row = mixRecommended([item("marketplace", "m1", ["sports"]), item("reel", "r1", ["#Sports", "news"]), item("hub", "h1", ["pokemon"])], { excludedTopics: ["sports"] });
    expect(row.map((r) => r.id)).toEqual(["h1"]);
  });
  it("leaves out items already shown elsewhere on Home", () => {
    expect(mixRecommended([item("marketplace", "m1"), item("marketplace", "m2")], { skipIds: ["m1"] }).map((r) => r.id)).toEqual(["m2"]);
  });
  it("does not let one owner fill the row", () => {
    const row = mixRecommended(["a", "b", "c", "d"].map((id) => item("marketplace", id, [], "seller")).concat(item("marketplace", "e", [], "other")));
    expect(row.filter((r) => r.ownerId === "seller")).toHaveLength(2);
    expect(row.some((r) => r.id === "e")).toBe(true);
  });
  it("is empty when nothing is eligible, never filled with anything else", () => {
    expect(mixRecommended([])).toEqual([]);
  });
});
