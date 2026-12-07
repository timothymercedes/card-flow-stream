import { describe, expect, it } from "vitest";
import { customReelTopics, reelCategoryKeys, reelsInTopic } from "@/lib/reels";

const reels = [
  { caption: "Debate night #politics" }, { caption: "New pull! #collection #funny" },
  { caption: "No tags at all" }, { caption: "Sunday #carshow" }, { caption: "More #CarShow clips" },
];
describe("Reel topics", () => {
  it("files a reel under every named topic its hashtags match", () => {
    expect(reelCategoryKeys("New pull! #collection #funny").sort()).toEqual(["comedy", "grading-collecting"]);
  });
  it("files a reel with no named topic under Other and never forces a commercial topic", () => {
    expect(reelCategoryKeys("No tags at all")).toEqual(["other"]);
    expect(reelsInTopic(reels, "other")).toHaveLength(3);
  });
  it("lets members make their own topics from hashtags", () => {
    expect(customReelTopics(reels)).toEqual(["carshow"]);
    expect(reelsInTopic(reels, "#carshow")).toHaveLength(2);
  });
  it("keeps every reel under All", () => { expect(reelsInTopic(reels, "all")).toHaveLength(5); });
});
