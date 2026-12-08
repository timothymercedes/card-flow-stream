import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT, HOME_EMPTY_TEXT, HOME_SECTION_KEYS, HOME_SECTION_LABEL, moveHomeSection, normalizeHomeLayout, setHomeSectionHidden, visibleHomeSections } from "./homeLayout";

describe("homepage layout", () => {
  it("defaults to the nine approved sections in the approved order", () => {
    expect(visibleHomeSections(DEFAULT_HOME_LAYOUT).map((k) => HOME_SECTION_LABEL[k])).toEqual([
      "Stories", "Community", "Trending Marketplace", "Live Now", "Marketplace", "PB Hub", "Recently Sold", "Recommended For You", "Public Vault",
    ]);
  });
  it("has no separate Reels section", () => {
    expect(HOME_SECTION_KEYS as readonly string[]).not.toContain("reels");
  });
  it("gives every section the approved empty wording", () => {
    expect(HOME_EMPTY_TEXT).toEqual({
      stories: "Share your first Story.", community: "Connect with the PullBid Live community.", trending: "Discover products gaining attention.",
      live: "No live shows at the moment.", market: "New listings will appear here.", hub: "New products coming soon.",
      sold: "Recent sales will appear here.", recommended: "Explore more to discover personalized recommendations.", vault: "Discover collections shared by our community.",
    });
  });
  it("gives a member with nothing saved, or broken saved data, the default layout", () => {
    expect(normalizeHomeLayout(null)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout("x")).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout({ order: 5, hidden: "live" })).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("keeps a member's older saved order, drops the retired Reels section and adds the new sections where they belong", () => {
    const layout = normalizeHomeLayout({ order: ["live", "stories", "community", "trending", "reels", "sold", "recommended"], hidden: ["reels", "sold", "top-trades"] });
    expect(layout.order).toEqual(["live", "market", "hub", "stories", "community", "trending", "sold", "recommended", "vault"]);
    expect(layout.hidden).toEqual(["sold"]);
  });
  it("never adds a section that is not approved and never loses one", () => {
    const layout = normalizeHomeLayout({ order: ["vault", "top-sellers", "vault", "live"], hidden: [] });
    expect([...layout.order].sort()).toEqual([...HOME_SECTION_KEYS].sort());
    expect(layout.order.slice(0, 1)).toEqual(["stories"]);
  });
  it("lets a member reorder sections", () => {
    const moved = moveHomeSection(DEFAULT_HOME_LAYOUT, "live", -1);
    expect(moved.order.slice(0, 4)).toEqual(["stories", "community", "live", "trending"]);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "stories", -1)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "vault", 1)).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("lets a member hide a section and bring it back", () => {
    const hidden = setHomeSectionHidden(DEFAULT_HOME_LAYOUT, "hub", true);
    expect(visibleHomeSections(hidden)).not.toContain("hub");
    expect(visibleHomeSections(setHomeSectionHidden(hidden, "hub", false))).toEqual(DEFAULT_HOME_LAYOUT.order);
  });
});
