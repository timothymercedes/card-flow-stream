import { describe, expect, it } from "vitest";
import { supportsCardCatalog, categoryToGameId } from "./scannerGame";

describe("category-specific card catalog routing", () => {
  it.each(["Electronics", "Automotive", "Fashion", "Tools", "Home goods", "Beauty", "Toys", "Collectibles", "General merchandise", "Sports & Outdoors", "sports_outdoors", "Sports equipment", "Disney toys", "Star Wars action figures", "Pokémon plush toys", "", null])("never sends %s to a trading-card catalogue", category => {
    expect(supportsCardCatalog(category)).toBe(false);
  });
  it.each([["Pokémon", "pokemon"], ["Pokémon TCG", "pokemon"], ["Magic: The Gathering", "mtg"], ["Yu-Gi-Oh!", "yugioh"], ["One Piece", "onepiece"], ["Sports cards", "sports"], ["Disney Lorcana", "lorcana"], ["Star Wars Unlimited", "swu"]])("keeps %s in its own provider family", (category, game) => {
    expect(supportsCardCatalog(category)).toBe(true);
    expect(categoryToGameId(category)).toBe(game);
  });
});