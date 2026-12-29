import { describe, expect, it } from "vitest";
import { supportsCardCatalog, categoryToGameId, isGenericCardCategory, cardMatchCategory } from "./scannerGame";

describe("category-specific card catalog routing", () => {
  it.each(["Electronics", "Automotive", "Fashion", "Tools", "Home goods", "Beauty", "Toys", "Collectibles", "General merchandise", "Sports & Outdoors", "sports_outdoors", "Sports equipment", "Disney toys", "Star Wars action figures", "Pokémon plush toys", "", null])("never sends %s to a trading-card catalogue", category => {
    expect(supportsCardCatalog(category)).toBe(false);
  });
  it.each([["Pokémon", "pokemon"], ["Pokémon TCG", "pokemon"], ["Magic: The Gathering", "mtg"], ["Yu-Gi-Oh!", "yugioh"], ["One Piece", "onepiece"], ["Sports cards", "sports"], ["Disney Lorcana", "lorcana"], ["Star Wars Unlimited", "swu"]])("keeps %s in its own provider family", (category, game) => {
    expect(supportsCardCatalog(category)).toBe(true);
    expect(categoryToGameId(category)).toBe(game);
  });
  it.each(["Trading Card", "trading cards", "TCG", "Sports - Basketball", "Sports Cards - Baseball", "Basketball cards", "Football trading cards"])("keeps the card %s matched and priced", category => {
    expect(supportsCardCatalog(category)).toBe(true);
  });
  it("searches every card game for the app's default card category only", () => {
    expect(isGenericCardCategory("Trading Card")).toBe(true);
    expect(isGenericCardCategory("Pokémon")).toBe(false);
    expect(isGenericCardCategory("Collectibles")).toBe(false);
    expect(categoryToGameId("Sports - Basketball")).toBe("sports");
  });
  it.each(["Sports - Outdoors", "Sports: Equipment", "Sports apparel", "Trading card sleeves", "Card table"])("still keeps %s out of the card catalogue", category => {
    expect(supportsCardCatalog(category)).toBe(false);
  });
  it("matches a card saved without a category only when card details were given", () => {
    expect(cardMatchCategory("", { set: "Base Set", number: "" })).toBe("Trading Card");
    expect(cardMatchCategory(null, { number: "4/102" })).toBe("Trading Card");
    expect(categoryToGameId(cardMatchCategory("", { set: "Magic set", number: "1" }))).toBe("other");
    expect(categoryToGameId(cardMatchCategory("Sports - Basketball", { number: "1" }))).toBe("sports");
    expect(cardMatchCategory("", { set: " ", number: "" })).toBeUndefined();
    expect(cardMatchCategory("Electronics", { set: "x" })).toBe("Electronics");
  });
});
