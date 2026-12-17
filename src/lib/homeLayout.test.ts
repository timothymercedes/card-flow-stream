import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT, HOME_EMPTY_TEXT, HOME_SECTION_KEYS, HOME_SECTION_LABEL, moveHomeSection, normalizeHomeLayout, setHomeSectionHidden, visibleHomeSections } from "./homeLayout";

describe("homepage layout", () => {
  it("defaults to the approved sections in the approved order, with Reels as its own section after Community", () => {
    expect(visibleHomeSections(DEFAULT_HOME_LAYOUT).map((k) => HOME_SECTION_LABEL[k])).toEqual([
      "Stories", "Live Now", "Community", "Reels", "Trending Marketplace", "Marketplace", "PB Store", "Public Vault", "Recently Sold", "PB Bazaar", "Recommended For You",
    ]);
    expect(DEFAULT_HOME_LAYOUT.order).toContain("upcoming");
    expect(DEFAULT_HOME_LAYOUT.order).toContain("trade");
  });
  it("keeps Reels as a section of its own, never inside Community", () => {
    expect(HOME_SECTION_KEYS.indexOf("reels")).toBe(HOME_SECTION_KEYS.indexOf("community") + 1);
  });
  it("gives every section the approved empty wording", () => {
    expect(HOME_EMPTY_TEXT).toEqual({
      stories: "Share your first Story.", community: "Connect with the PullBid Live community.", reels: "Short videos from members will appear here.", trending: "No active promotions right now.",
      live: "No live shows at the moment.", upcoming: "No shows are scheduled yet.", market: "New listings will appear here.", hub: "New products coming soon.",
      bazaar: "New PB Bazaar products will appear here.", trade: "Items open for trade will appear here.",
      sold: "Recent sales will appear here.", recommended: "Explore more to discover personalized recommendations.", vault: "Discover collections shared by our community.",
    });
  });
  it("gives a member with nothing saved, or broken saved data, the default layout", () => {
    expect(normalizeHomeLayout(null)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout("x")).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout({ order: 5, hidden: "live" })).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("keeps a member's older saved order and choices and adds the new sections where they belong", () => {
    const layout = normalizeHomeLayout({ order: ["live", "stories", "community", "trending", "reels", "sold", "recommended"], hidden: ["reels", "sold", "top-trades"] });
    expect(layout.order).toEqual(["live", "stories", "community", "trending", "market", "hub", "vault", "reels", "sold", "bazaar", "recommended", "upcoming", "trade"]);
    expect(layout.hidden).toEqual(["reels", "sold"]);
  });
  it("never overwrites a layout the member arranged themselves", () => {
    const own = ["vault", "stories", "live", "community", "reels", "trending", "market", "hub", "sold", "bazaar", "recommended", "upcoming", "trade"];
    expect(normalizeHomeLayout({ order: own, hidden: ["bazaar"] })).toEqual({ order: own, hidden: ["bazaar"] });
  });
  it("moves a member who never rearranged Home to the new default order and keeps what they hid", () => {
    const earlier = ["stories", "community", "reels", "trending", "live", "upcoming", "market", "hub", "bazaar", "trade", "sold", "recommended", "vault"];
    expect(normalizeHomeLayout({ order: earlier, hidden: [] })).toEqual(DEFAULT_HOME_LAYOUT);
    expect(normalizeHomeLayout({ order: earlier, hidden: ["bazaar"] })).toEqual({ order: DEFAULT_HOME_LAYOUT.order, hidden: ["bazaar", "upcoming", "trade"] });
  });
  it("gives guests the default order", () => {
    expect(visibleHomeSections(DEFAULT_HOME_LAYOUT).slice(0, 4)).toEqual(["stories", "live", "community", "reels"]);
  });
  it("never adds a section that is not approved and never loses one", () => {
    const layout = normalizeHomeLayout({ order: ["vault", "top-sellers", "vault", "live"], hidden: [] });
    expect([...layout.order].sort()).toEqual([...HOME_SECTION_KEYS].sort());
    expect(layout.order.slice(0, 1)).toEqual(["stories"]);
  });
  it("lets a member reorder sections", () => {
    const moved = moveHomeSection(DEFAULT_HOME_LAYOUT, "trending", -1);
    expect(moved.order.slice(0, 5)).toEqual(["stories", "live", "community", "trending", "reels"]);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "stories", -1)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(moveHomeSection(DEFAULT_HOME_LAYOUT, "trade", 1)).toEqual(DEFAULT_HOME_LAYOUT);
  });
  it("lets a member hide a section and bring it back", () => {
    const hidden = setHomeSectionHidden(DEFAULT_HOME_LAYOUT, "hub", true);
    expect(visibleHomeSections(hidden)).not.toContain("hub");
    expect(visibleHomeSections(setHomeSectionHidden(hidden, "hub", false))).toEqual(visibleHomeSections(DEFAULT_HOME_LAYOUT));
  });
  it("lets a member switch Upcoming Shows or PB Trade back on and keeps that choice", () => {
    const withTrade = setHomeSectionHidden(DEFAULT_HOME_LAYOUT, "trade", false);
    expect(visibleHomeSections(withTrade)).toContain("trade");
    expect(normalizeHomeLayout(withTrade)).toEqual(withTrade);
  });
});
