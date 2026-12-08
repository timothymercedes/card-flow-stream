import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT, HOME_SECTION_LABEL, moveHomeSection, normalizeHomeLayout, setHomeSectionHidden, visibleHomeSections } from "./homeLayout";

describe("homepage layout", () => {
  it("defaults to the Stories row followed by the approved six sections in the approved order", () => {
    expect(visibleHomeSections(DEFAULT_HOME_LAYOUT).map((k) => HOME_SECTION_LABEL[k])).toEqual([
      "Stories", "Community", "Trending", "Live Now", "Reels", "Recently Sold", "Recommended For You",
    ]);
  });
  it("gives a member with nothing saved, or broken saved data, the default layout", () => {
    expect(normalizeHomeLayout(null)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout("x")).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout({ order: 5, hidden: "live" })).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("never adds a section that is not approved and never loses one", () => {
    const layout = normalizeHomeLayout({ order: ["reels", "top-sellers", "reels", "live"], hidden: ["top-trades", "sold"] });
    expect(layout.order).toEqual(["reels", "live", "stories", "community", "trending", "sold", "recommended"]);
    expect(layout.hidden).toEqual(["sold"]);
  });
  it("lets a member reorder sections", () => {
    const moved = moveHomeSection(DEFAULT_HOME_LAYOUT, "live", -1);
    expect(moved.order).toEqual(["stories", "community", "live", "trending", "reels", "sold", "recommended"]);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "stories", -1)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "recommended", 1)).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("lets a member hide a section and bring it back", () => {
    const hidden = setHomeSectionHidden(DEFAULT_HOME_LAYOUT, "reels", true);
    expect(visibleHomeSections(hidden)).toEqual(["stories", "community", "trending", "live", "sold", "recommended"]);
    expect(visibleHomeSections(setHomeSectionHidden(hidden, "reels", false))).toEqual(DEFAULT_HOME_LAYOUT.order);
  });
});
