// Destinations for the homepage hero category tiles. Every entry points at an existing
// Marketplace department page (by its slug and, where used, one of its own subcategories),
// an existing PB Bazaar department, or the Marketplace itself; homeHeroLinks.test.ts fails
// when a tile names something those pages do not have.
import type { BazaarDepartment } from "./bazaarDepartments";

export type HeroTileKey =
  | "trading-cards" | "collectibles" | "electronics" | "gaming" | "sneakers"
  | "apparel" | "home-kitchen" | "toys" | "beauty" | "more";

type Base = { key: HeroTileKey; label: string };
export type HeroTile =
  | (Base & { kind: "department"; slug: string; subcategory?: string })
  | (Base & { kind: "bazaar"; dept: BazaarDepartment })
  | (Base & { kind: "market" });

export const HERO_TILES: readonly HeroTile[] = [
  { key: "trading-cards", label: "Trading Cards", kind: "department", slug: "collectibles" },
  { key: "collectibles", label: "Collectibles", kind: "department", slug: "collectibles", subcategory: "other" },
  { key: "electronics", label: "Electronics", kind: "department", slug: "electronics" },
  { key: "gaming", label: "Gaming", kind: "department", slug: "gaming" },
  { key: "sneakers", label: "Sneakers", kind: "department", slug: "fashion", subcategory: "Sneakers" },
  { key: "apparel", label: "Apparel", kind: "department", slug: "fashion", subcategory: "Clothing" },
  { key: "home-kitchen", label: "Home & Kitchen", kind: "department", slug: "home" },
  { key: "toys", label: "Toys", kind: "department", slug: "collectibles", subcategory: "plush" },
  // Marketplace has no Beauty department; PB Bazaar does.
  { key: "beauty", label: "Beauty", kind: "bazaar", dept: "Beauty" },
  { key: "more", label: "More", kind: "market" },
];

// Marketplace's own listing-type filter values (see kindOptions in routes/market.index.tsx).
export const HERO_BUY_NOW_SEARCH = { filters: { kind: "buy_now" } };
export const HERO_AUCTIONS_SEARCH = { filters: { kind: "auction" } };
/** Bid: the same Marketplace auctions, soonest-ending first. */
export const HERO_BID_SEARCH = { filters: { kind: "auction" }, sort: "ending_soon" };
