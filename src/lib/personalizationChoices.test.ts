import { describe, expect, it } from "vitest";
import { mergePersonalizationInterests, recommendationTopics, selectedPersonalizationTopics } from "./personalizationChoices";
import { mixRecommended, type RecItem } from "./homeRecommended";

describe("account personalization choices", () => {
  it("keeps card, sport and franchise choices alongside department choices", () => {
    expect(mergePersonalizationInterests([], ["fashion"], ["pokemon", "nfl", "marvel"])).toEqual(["fashion", "collectibles", "pokemon", "nfl", "marvel"]);
  });

  it("replaces managed topics without deleting an unrelated existing interest", () => {
    const saved = mergePersonalizationInterests(["comedy", "pokemon", "nfl"], ["gaming"], ["yugioh"]);
    expect(saved).toEqual(["gaming", "collectibles", "comedy", "yugioh"]);
    expect(saved).not.toContain("pokemon");
    expect(saved).not.toContain("nfl");
  });

  it("removes old card topics when collectibles and all topics are cleared", () => {
    expect(mergePersonalizationInterests(["pokemon", "nfl"], [], [])).toEqual([]);
  });

  it("reads only known topic choices back from the account", () => {
    expect(selectedPersonalizationTopics(["pokemon", "not-a-choice", "nfl"])).toEqual(["pokemon", "nfl"]);
  });

  it("uses a chosen league or franchise named in a title to rank recommendations", () => {
    expect(recommendationTopics("NFL rookie autograph", ["sports"], ["nfl"])).toEqual(["sports", "nfl"]);
    expect(recommendationTopics("Marvel Legends figure", ["collectibles"], ["marvel"])).toEqual(["collectibles", "marvel"]);
    expect(recommendationTopics("Football rookie autograph", ["sports"], ["nfl"])).toEqual(["sports"]);
    const items = ([
      { id: "other", kind: "marketplace", title: "Baseball rookie autograph", imageUrl: null, detail: null, ownerId: "a", topics: ["sports"] },
      { id: "nfl-card", kind: "marketplace", title: "NFL rookie autograph", imageUrl: null, detail: null, ownerId: "b", topics: ["sports"] },
    ] satisfies RecItem[]).map((item) => ({ ...item, topics: recommendationTopics(item.title, item.topics, ["nfl"]) }));
    expect(mixRecommended(items, { interests: ["nfl"], limit: 2 })[0]?.id).toBe("nfl-card");
  });
});
