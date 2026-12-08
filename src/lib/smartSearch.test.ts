import { describe, expect, it } from "vitest";
import { addRecent, brandSuggestions, buildVocabulary, categorySuggestions, cleanRecent, correctQuery, editDistance, rankBy, rankText, removeRecent, safePattern, suggestionPrice, typoMatch, MAX_RECENT } from "./smartSearch";

describe("Smart Search rules", () => {
  it("keeps recent searches newest first, without repeats, and deletes one at a time", () => {
    let r = addRecent([], "pikachu");
    r = addRecent(r, "Jordan 1");
    r = addRecent(r, "PIKACHU");
    expect(r).toEqual(["PIKACHU", "Jordan 1"]);
    expect(removeRecent(r, "jordan 1")).toEqual(["PIKACHU"]);
    expect(cleanRecent(Array.from({ length: 20 }, (_, i) => `t${i}`))).toHaveLength(MAX_RECENT);
    expect(cleanRecent("nonsense")).toEqual([]);
  });
  it("tolerates one slip in a normal word and two in a long one, never in a short one", () => {
    expect(editDistance("charizard", "charizrad")).toBe(1);
    expect(typoMatch("eletronics", "electronics")).toBe(true);
    expect(typoMatch("nikee", "nike")).toBe(true);
    expect(typoMatch("cat", "car")).toBe(false);
    expect(typoMatch("guitar", "gaming")).toBe(false);
  });
  it("ranks a whole match above a prefix, a word prefix, a contained match and a near miss", () => {
    const names = ["Nikke shop", "Sneakernike", "Vintage Nike Air", "Nike", "Nike Dunk Low", "Adidas"];
    expect(rankBy(names, "nike", (n) => n, 10)).toEqual(["Nike", "Nike Dunk Low", "Vintage Nike Air", "Sneakernike", "Nikke shop"]);
    expect(rankText("Adidas", "nike")).toBe(0);
  });
  it("suggests departments, even from a misspelling", () => {
    expect(categorySuggestions("elec").map((c) => c.value)).toEqual(["electronics"]);
    expect(categorySuggestions("eletronics").map((c) => c.label)).toEqual(["Electronics"]);
    expect(categorySuggestions("zzzz")).toEqual([]);
  });
  it("suggests only brands that are on the matching products", () => {
    const items = [{ product_details: { brand: "DeWalt" } }, { product_details: { brand: "dewalt" } }, { product_details: { brand: "Makita" } }, { product_details: {} }];
    expect(brandSuggestions(items, "dew")).toEqual(["DeWalt"]);
  });
  it("corrects spelling only toward words that exist on current listings", () => {
    const vocab = buildVocabulary([{ title: "Charizard Holo 1st Edition", storefront_name: "Card Kings", product_details: { brand: "Pokemon" } }]);
    expect(correctQuery("charizrad holo", vocab)).toBe("charizard holo");
    expect(correctQuery("pokmon", vocab)).toBe("pokemon");
    expect(correctQuery("charizard", vocab)).toBeNull();
    expect(correctQuery("xylophone", vocab)).toBeNull();
  });
  it("shows the bid for an auction, the price otherwise, and no price rather than zero", () => {
    expect(suggestionPrice({ is_auction: true, current_bid: 12, starting_bid: 5, price: 99 })).toBe(12);
    expect(suggestionPrice({ is_auction: true, current_bid: null, starting_bid: 5 })).toBe(5);
    expect(suggestionPrice({ is_auction: false, price: null, buy_now_price: 30 })).toBe(30);
    expect(suggestionPrice({ is_auction: false, price: 0 })).toBeNull();
  });
  it("drops characters that would change a pattern filter", () => {
    expect(safePattern("a,b(c)%d*")).toBe("a b c d");
  });
});
