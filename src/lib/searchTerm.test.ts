import { describe, expect, it } from "vitest";
import { categoriesNamedBy, searchMatches } from "./searchTerm";
import { DEFAULT_DISCOVERY, discoveryAllowed } from "./discoveryPreferences";

describe("universal search matching", () => {
  it("treats Pokemon and Pokémon as the same search", () => {
    for (const term of ["pokemon", "Pokémon", "POKEMON"]) {
      expect(searchMatches(term, ["Dragonite Holo"], ["Pokémon"])).toBe(true);
      expect(searchMatches(term, ["Dragonite Holo"], ["pokemon"])).toBe(true);
      expect(searchMatches(term, ["Pokémon Jolteon"])).toBe(true);
    }
  });
  it("finds an item by its own words in any order and ignores unrelated ones", () => {
    expect(searchMatches("dugtrio dark", ["Dark Dugtrio 1st Edition"])).toBe(true);
    expect(searchMatches("nike", ["Dragonite Holo"], ["pokemon"])).toBe(false);
    expect(searchMatches("nike", ["Cotton bedding set"], ["Home"])).toBe(false);
  });
  it("lets a group name bring its categories", () => {
    expect(categoriesNamedBy("Trading Cards")).toContain("pokemon");
    expect(searchMatches("trading cards", ["Dragonite"], ["Pokémon"])).toBe(true);
    expect(searchMatches("trading cards", ["Running shoes"], ["Sneakers"])).toBe(false);
  });
  it("an empty search keeps everything", () => { expect(searchMatches("", ["anything"])).toBe(true); });
  it("homepage sections keep only matching entries while a search is active", () => {
    const searching = { ...DEFAULT_DISCOVERY, search: "pokemon" };
    expect(discoveryAllowed(searching, "Dragonite", ["Pokémon"])).toBe(true);
    expect(discoveryAllowed(searching, "Air Max 90", ["Sneakers"])).toBe(false);
    expect(discoveryAllowed(DEFAULT_DISCOVERY, "Air Max 90", ["Sneakers"])).toBe(true);
  });
  it("a search is intentional, so a member's hidden topics do not hide what they searched for", () => {
    expect(discoveryAllowed({ ...DEFAULT_DISCOVERY, exclusions: ["pokemon"], search: "pokemon" }, "Pokemon Jolteon")).toBe(true);
  });
});
