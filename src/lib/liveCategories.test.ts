import { describe, expect, it } from "vitest";
import { MATURE_TAG } from "./streamTaxonomy";
import { addShowCategory, addTypedCategory, chosenCategories, cleanOwnCategory, MAX_SHOW_CATEGORIES, primaryCategory, removeShowCategory, searchCategories, setPrimaryCategory, showCategory, popularCategories } from "./liveCategories";

const tagsOf = (r: ReturnType<typeof addShowCategory>) => { if (!r.ok) throw new Error(r.reason); return r.tags; };

describe("live show categories", () => {
  it("finds categories and subcategories by what the seller types", () => {
    expect(searchCategories("pok")[0]?.label).toBe("Pokémon");
    expect(searchCategories("sneak").map((c) => c.label)).toContain("Sneakers");
    expect(searchCategories("basketball")[0]).toMatchObject({ label: "Basketball Cards", parent: "sports" });
    expect(searchCategories("   ")).toEqual([]);
  });

  it("keeps the first category as the primary one and lets the seller change it", () => {
    let tags = tagsOf(addShowCategory([], "pokemon"));
    tags = tagsOf(addShowCategory(tags, "sports"));
    expect(primaryCategory(tags)?.value).toBe("pokemon");
    tags = setPrimaryCategory(tags, "sports");
    expect(chosenCategories(tags).map((c) => c.value)).toEqual(["sports", "pokemon"]);
  });

  it("files a subcategory and a seller's own category under a parent that discovery already filters on", () => {
    const sub = tagsOf(addTypedCategory([], "Sneakers"));
    expect(sub).toEqual(["custom:fashion/Sneakers", "fashion"]);
    expect(chosenCategories(sub).map((c) => c.label)).toEqual(["Sneakers"]);
    const own = tagsOf(addTypedCategory([], "Vintage Lego Sets"));
    expect(own).toEqual(["custom:toys/Vintage Lego Sets", "toys"]);
    expect(tagsOf(addTypedCategory([], "Fountain Pens"))).toEqual(["custom:other/Fountain Pens", "other"]);
    expect(showCategory("custom:toys/Vintage Lego Sets")).toMatchObject({ label: "Vintage Lego Sets", parentLabel: "Toys & Figures" });
  });

  it("turns a typed name that already exists into that category instead of a duplicate", () => {
    expect(tagsOf(addTypedCategory([], "  pokemon "))).toEqual(["pokemon"]);
    const tags = tagsOf(addTypedCategory([], "Vintage Lego"));
    expect(addTypedCategory(tags, "vintage  LEGO")).toEqual({ ok: false, reason: "You already added that category." });
    expect(addShowCategory(["pokemon"], "pokemon").ok).toBe(false);
  });

  it("refuses prohibited names, links and spam", () => {
    for (const bad of ["Replica Jordans", "cheap guns", "pay on venmo", "visit www.deals.com", "weed", "aaaaaaa", "12345", "deal deal deal", "a", "one two three four five six"]) {
      expect(cleanOwnCategory(bad).ok, bad).toBe(false);
    }
    expect(cleanOwnCategory("Vintage Pyrex")).toEqual({ ok: true, name: "Vintage Pyrex" });
  });

  it("limits how many categories and own categories a show can have", () => {
    let tags: string[] = [];
    for (const v of ["pokemon", "sports", "toys", "comics", "gaming"]) tags = tagsOf(addShowCategory(tags, v));
    expect(chosenCategories(tags)).toHaveLength(MAX_SHOW_CATEGORIES);
    expect(addShowCategory(tags, "tools").ok).toBe(false);
    let own = tagsOf(addTypedCategory([], "Fountain Pens"));
    own = tagsOf(addTypedCategory(own, "Typewriters"));
    expect(addTypedCategory(own, "Vinyl Records").ok).toBe(false);
  });

  it("removes a category with the parent it brought, and never touches the mature-room flag", () => {
    const tags = [...tagsOf(addTypedCategory(["pokemon"], "Sneakers")), MATURE_TAG];
    const next = removeShowCategory(tags, "custom:fashion/Sneakers");
    expect(next).toEqual(["pokemon", MATURE_TAG]);
    expect(showCategory(MATURE_TAG)).toBeNull();
    expect(setPrimaryCategory(tags, "custom:fashion/Sneakers")).toEqual(["custom:fashion/Sneakers", "fashion", "pokemon", MATURE_TAG]);
  });

  it("orders popular categories by real use", () => {
    expect(popularCategories({ sports: 9, toys: 4 }, 2).map((c) => c.value)).toEqual(["sports", "toys"]);
  });
});

describe("stored categories are checked again when shown", () => {
  it("never shows a saved name that breaks the rules", () => {
    expect(showCategory("custom:other/cheap guns")).toBeNull();
    expect(chosenCategories(["custom:other/visit www.x.com", "other", "pokemon"]).map((c) => c.value)).toEqual(["other", "pokemon"]);
  });
});
