import { describe, expect, it } from "vitest";
import { HERO_TILES } from "./homeHeroLinks";
import { shoppingDepartment } from "./categoryShoppingConfig";
import { BAZAAR_DEPARTMENTS } from "./bazaarDepartments";

describe("homepage hero category tiles", () => {
  it("shows the ten requested tiles in order", () => {
    expect(HERO_TILES.map((t) => t.label)).toEqual([
      "Trading Cards", "Collectibles", "Electronics", "Gaming", "Sneakers",
      "Apparel", "Home & Kitchen", "Toys", "Beauty", "More",
    ]);
  });

  it("only points at departments and subcategories that exist", () => {
    for (const tile of HERO_TILES) {
      if (tile.kind === "department") {
        const department = shoppingDepartment(tile.slug);
        expect(department, tile.label).toBeDefined();
        if (tile.subcategory) {
          expect(department?.subcategories.map((s) => s.value), tile.label).toContain(tile.subcategory);
        }
      } else if (tile.kind === "bazaar") {
        expect(BAZAAR_DEPARTMENTS as readonly string[], tile.label).toContain(tile.dept);
      }
    }
  });
});
