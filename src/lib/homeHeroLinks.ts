// The Marketplace hero category tiles. A tile never leaves the Marketplace: it narrows the results
// under the hero (seller listings first, matching PB Bazaar products below, kept apart).
// Each tile names a real Marketplace department, optionally a group of that department's own
// categories or a product type, and the PB Bazaar department shown underneath.
// homeHeroLinks.test.ts fails when a tile names something those pages do not have.
import type { BazaarDepartment } from "./bazaarDepartments";
import { LISTING_CATEGORIES } from "./listingCategories";

export type HeroTileKey =
  | "trading-cards" | "collectibles" | "electronics" | "gaming" | "sneakers"
  | "apparel" | "home-kitchen" | "toys" | "beauty" | "more";

export type HeroTile = {
  key: HeroTileKey;
  label: string;
  /** Marketplace department searched; null when Marketplace has no such department (PB Bazaar only). */
  department: string | null;
  /** Category keys (LISTING_CATEGORIES) that belong to the tile; omitted = the whole department. */
  categories?: readonly string[];
  /** Product type inside the department (product_details.type). */
  type?: string;
  /** PB Bazaar department shown below the seller listings, with optional search words inside it. */
  bazaar?: { dept: BazaarDepartment; search?: string };
};

/** Card games and sports cards: a Pokémon card is both a Trading Card and a Collectible. */
export const TRADING_CARD_CATEGORIES = ["pokemon", "one_piece", "magic", "yugioh", "dragon_ball", "lorcana", "digimon", "weiss", "sports"] as const;

export const HERO_TILES: readonly HeroTile[] = [
  { key: "trading-cards", label: "Trading Cards", department: "collectibles", categories: TRADING_CARD_CATEGORIES, bazaar: { dept: "Collectibles" } },
  // Everything collectible: card games, sports and non-sports cards, figures, comics, memorabilia and the rest.
  { key: "collectibles", label: "Collectibles", department: "collectibles", bazaar: { dept: "Collectibles" } },
  { key: "electronics", label: "Electronics", department: "electronics", bazaar: { dept: "Electronics" } },
  { key: "gaming", label: "Gaming", department: "gaming", bazaar: { dept: "Electronics", search: "gaming" } },
  { key: "sneakers", label: "Sneakers", department: "fashion", type: "Sneakers", bazaar: { dept: "Footwear" } },
  { key: "apparel", label: "Apparel", department: "fashion", type: "Clothing", bazaar: { dept: "Fashion" } },
  { key: "home-kitchen", label: "Home & Kitchen", department: "home", bazaar: { dept: "Home" } },
  { key: "toys", label: "Toys", department: "collectibles", categories: ["plush", "funko", "anime_figures"], bazaar: { dept: "Toys & Hobbies" } },
  // Marketplace has no Beauty department; PB Bazaar does.
  { key: "beauty", label: "Beauty", department: null, bazaar: { dept: "Beauty" } },
  // "More" clears the category and shows every department.
  { key: "more", label: "More", department: "all" },
];

export function heroTile(key: string | undefined | null): HeroTile | undefined {
  return key && key !== "more" ? HERO_TILES.find((t) => t.key === key) : undefined;
}

const compact = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const CATEGORY_BY_NAME = new Map<string, string>(LISTING_CATEGORIES.flatMap((c) => [[compact(c.value), c.value], [compact(c.label), c.value]] as [string, string][]));
// Names members and older tools have used for the same categories.
for (const [alias, key] of [["mtg", "magic"], ["magic", "magic"], ["pokemontcg", "pokemon"], ["sportscards", "sports"], ["sportscard", "sports"], ["lorcana", "lorcana"], ["weiss", "weiss"], ["funko", "funko"], ["funkopop", "funko"], ["comics", "manga"], ["manga", "manga"], ["plush", "plush"], ["toys", "plush"]] as const) CATEGORY_BY_NAME.set(alias, key);

/**
 * Listings store a category either as its key ("pokemon") or as its display name ("Pokémon").
 * Both mean the same category; anything unknown in the collectibles department counts as "other".
 */
export function categoryKey(category: string | null | undefined): string {
  return CATEGORY_BY_NAME.get(compact(category ?? "")) ?? "other";
}

/**
 * The category that the typed words name ("pokemon", "Pokémon", "one piece", "mtg"), or undefined.
 * Words that name no category, and the catch-all "other", are left to the ordinary text search.
 */
export function categoryNamedBy(words: string | null | undefined): string | undefined {
  const key = CATEGORY_BY_NAME.get(compact(words ?? ""));
  return key && key !== "other" ? key : undefined;
}

/** The stored key for a category name, or the name unchanged when it is not one of the collectible categories. */
export function storedCategory(category: string | null | undefined): string | null {
  const name = (category ?? "").trim();
  return name ? CATEGORY_BY_NAME.get(compact(name)) ?? name : null;
}

/** True when a listing belongs to the chosen category keys (accents, capitals and punctuation ignored). */
export function inCategories(listing: { category?: string | null }, keys: readonly string[]): boolean {
  return keys.includes(categoryKey(listing.category));
}

// Marketplace's own listing-type filter values (see kindOptions in routes/market.index.tsx).
export const HERO_BUY_NOW_SEARCH = { filters: { kind: "buy_now" } };
export const HERO_AUCTIONS_SEARCH = { filters: { kind: "auction" } };
/** Bid: the same Marketplace auctions, soonest-ending first. */
export const HERO_BID_SEARCH = { filters: { kind: "auction" }, sort: "ending_soon" };
