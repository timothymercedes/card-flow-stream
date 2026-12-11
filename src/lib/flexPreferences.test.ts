import { describe, expect, it } from "vitest";
import { DEFAULT_FLEX, MAX_FLEX_CATEGORIES, normalizeFlex, toggleFlexCategory } from "./flexPreferences";
import { normalizeHistory } from "./activityHistory";
import { MATURE_TAG } from "./streamTaxonomy";

describe("Flex Live preferences", () => {
  it("starts public, with no usual categories and no 18+ warning", () => {
    expect(normalizeFlex(null)).toEqual(DEFAULT_FLEX);
    expect(normalizeFlex("x")).toEqual({ audience: "public", categories: [], matureWarning: false });
  });
  it("keeps only real categories, once each, up to the limit, and never the 18+ marker", () => {
    const saved = normalizeFlex({ audience: "private", matureWarning: true, categories: ["pokemon", "pokemon", "nope", MATURE_TAG, 7, "sports", "comics", "toys", "gaming", "home"] });
    expect(saved.audience).toBe("private");
    expect(saved.matureWarning).toBe(true);
    expect(saved.categories).toEqual(["pokemon", "sports", "comics", "toys", "gaming"]);
    expect(saved.categories).toHaveLength(MAX_FLEX_CATEGORIES);
  });
  it("treats any other audience value as public, so a bad value can never make a show private or wider by accident", () => {
    expect(normalizeFlex({ audience: "everyone" }).audience).toBe("public");
    expect(normalizeFlex({ matureWarning: "yes" }).matureWarning).toBe(false);
  });
  it("adds and removes a category and refuses one past the limit", () => {
    let p = DEFAULT_FLEX;
    for (const tag of ["pokemon", "sports", "comics", "toys", "gaming"] as const) p = toggleFlexCategory(p, tag);
    expect(toggleFlexCategory(p, "home")).toBe(p);
    expect(toggleFlexCategory(p, "sports").categories).toEqual(["pokemon", "comics", "toys", "gaming"]);
  });
  it("travels inside the account-synced activity record and survives it being cleaned", () => {
    const history = normalizeHistory({ tracking: true, viewed: [], flex: { audience: "private", categories: ["pokemon"], matureWarning: true } });
    expect(history.flex).toEqual({ audience: "private", categories: ["pokemon"], matureWarning: true });
    expect(normalizeHistory({ viewed: [] }).flex).toBeUndefined();
  });
});
