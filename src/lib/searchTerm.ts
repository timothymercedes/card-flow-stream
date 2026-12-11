// Universal search matching shared by every section of the search results page (pure, client-safe).
// The sections are the homepage's own sections; inside the search page they keep only what fits the words typed.
import { createContext, useContext } from "react";
import { HERO_TILES, categoryKey, categoryNamedBy } from "./homeHeroLinks";

/** Words without capitals, accents or punctuation, so "pokemon" and "Pokémon" are the same word. */
export const plainText = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Category keys that the typed words name: one category ("pokemon"), or a whole group ("trading cards", "toys"). */
export function categoriesNamedBy(term: string): readonly string[] | undefined {
  const one = categoryNamedBy(term);
  if (one) return [one];
  const typed = plainText(term);
  const tile = typed ? HERO_TILES.find((t) => t.categories && plainText(t.label) === typed) : undefined;
  return tile?.categories;
}

/**
 * True when an entry fits the search: every typed word appears in its text (title, description, brand, username…),
 * or the words name the category the entry belongs to. An empty search fits everything.
 */
export function searchMatches(term: string | null | undefined, texts: readonly (string | null | undefined)[], categories: readonly (string | null | undefined)[] = []): boolean {
  const words = plainText(term).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = ` ${plainText([...texts, ...categories].filter(Boolean).join(" "))} `;
  if (words.every((w) => hay.includes(w))) return true;
  const named = categoriesNamedBy(term ?? "");
  return !!named && categories.some((c) => !!c && named.includes(categoryKey(c)));
}

/** The words being searched for, set by the search results page around the homepage sections it reuses. */
export const SearchTermContext = createContext("");
export const useSearchTerm = () => useContext(SearchTermContext);
/** The compact message a section shows when it has nothing for the current search. */
export const searchEmptyText = (term: string | undefined, otherwise: string) => (term ? `No matches for “${term}”.` : otherwise);
