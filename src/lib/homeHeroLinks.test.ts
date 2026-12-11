import { describe, expect, it } from "vitest";
import { HERO_TILES, TRADING_CARD_CATEGORIES, categoryKey, categoryNamedBy, heroTile, inCategories, storedCategory } from "./homeHeroLinks";
import { SHOPPING_DEPARTMENTS } from "./categoryShoppingConfig";
import { BAZAAR_DEPARTMENTS } from "./bazaarDepartments";
import { LISTING_CATEGORIES } from "./listingCategories";

describe("Marketplace hero category tiles", () => {
  it("shows the ten requested tiles in order", () => {
    expect(HERO_TILES.map((t) => t.label)).toEqual([
      "Trading Cards", "Collectibles", "Electronics", "Gaming", "Sneakers",
      "Apparel", "Home & Kitchen", "Toys", "Beauty", "More",
    ]);
  });

  it("only names departments, categories and PB Bazaar departments that exist", () => {
    const keys = LISTING_CATEGORIES.map((c) => c.value) as string[];
    for (const tile of HERO_TILES) {
      if (tile.department && tile.department !== "all") expect(SHOPPING_DEPARTMENTS.map((d) => d.value), tile.label).toContain(tile.department);
      for (const c of tile.categories ?? []) expect(keys, tile.label).toContain(c);
      if (tile.type) expect(SHOPPING_DEPARTMENTS.find((d) => d.value === tile.department)?.subcategories.map((s) => s.value), tile.label).toContain(tile.type);
      if (tile.bazaar) expect(BAZAAR_DEPARTMENTS as readonly string[], tile.label).toContain(tile.bazaar.dept);
    }
  });

  it("Collectibles covers the whole department and never narrows to 'other'", () => {
    const tile = heroTile("collectibles");
    expect(tile?.department).toBe("collectibles");
    expect(tile?.categories).toBeUndefined();
    expect(tile?.type).toBeUndefined();
  });

  it("treats a category key and its display name as the same category", () => {
    expect(categoryKey("pokemon")).toBe("pokemon");
    expect(categoryKey("Pokémon")).toBe("pokemon");
    expect(categoryKey("Magic: The Gathering")).toBe("magic");
    expect(categoryKey("Yu-Gi-Oh!")).toBe("yugioh");
    expect(categoryKey(null)).toBe("other");
    expect(categoryKey("wallpaper")).toBe("other");
  });

  it("a Pokémon listing is a Trading Card and not a Toy", () => {
    const dragonite = { category: "Pokémon" };
    expect(inCategories(dragonite, TRADING_CARD_CATEGORIES)).toBe(true);
    expect(inCategories(dragonite, heroTile("toys")?.categories ?? [])).toBe(false);
  });

  it("saves a Vault item's category under its key and keeps unknown names as written", () => {
    expect(storedCategory("Pokémon")).toBe("pokemon");
    expect(storedCategory("Watches")).toBe("Watches");
    expect(storedCategory("")).toBeNull();
  });

  it("More clears the category", () => {
    expect(heroTile("more")).toBeUndefined();
    expect(heroTile(undefined)).toBeUndefined();
  });
});

describe("words that name a category", () => {
  it("treats a category name the same with or without its accent or capitals", () => {
    expect(categoryNamedBy("pokemon")).toBe("pokemon");
    expect(categoryNamedBy("Pokémon")).toBe("pokemon");
    expect(categoryNamedBy("  POKEMON ")).toBe("pokemon");
  });
  it("leaves ordinary words to the text search", () => {
    expect(categoryNamedBy("Dragonite")).toBeUndefined();
    expect(categoryNamedBy("nike")).toBeUndefined();
    expect(categoryNamedBy("other")).toBeUndefined();
    expect(categoryNamedBy("")).toBeUndefined();
  });
});
