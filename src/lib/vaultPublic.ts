import { recordMediaReference } from './storageMedia';
/**
 * What anyone other than the owner may see of a Vault item (pure, client-safe).
 * Only the fields named here ever leave the server for a visitor. What the owner paid, estimated or market
 * values, totals, profit and price notes are not in the list, so they cannot leak through a new screen.
 * An asking price appears only when the owner published one on a listing.
 */
export const VAULT_PUBLIC_COLUMNS = "id,user_id,name,image_url,category,condition,is_graded,grader,grade,tcg_set,tcg_number,tcg_year,rarity,description,visibility,accept_offers,accept_trades,listed_listing_id,is_sold,is_demo,created_at" as const;

/** Fields that must never reach a visitor. Used by tests and by the server's last check before sending. */
export const VAULT_PRIVATE_FIELDS = [
  "purchase_price", "purchase_date", "purchased_from", "estimated_value", "market_price", "price", "custom_price", "custom_price_source",
  "graded_price", "condition_prices", "grade_values", "price_high", "price_low", "price_range_high", "price_range_low", "recent_sales_avg",
  "last_sold_price", "pricing_details", "price_source", "price_source_url", "price_confidence", "price_tier", "price_is_ai", "price_locked",
  "price_updated_at", "last_valued_at", "identification_details", "match_history", "ai_suggestion", "confidence_score",
] as const;

export type VaultVisibility = "public" | "followers" | "friends" | "private";
export type PublicVaultItem = {
  id: string; ownerId: string; ownerName: string | null; name: string; imageUrl: string | null; category: string | null; condition: string | null;
  grade: string | null; set: string | null; number: string | null; year: string | null; rarity: string | null; description: string | null;
  visibility: VaultVisibility; acceptsOffers: boolean; acceptsTrades: boolean; listingId: string | null;
  /** Published asking price of the owner's own active listing, in cents; null when none was published. */
  askingCents: number | null; hearts: number | null; hearted: boolean; addedAt: string;
};

const str = (v: unknown): string | null => { const s = typeof v === "string" ? v.trim() : ""; return s || null; };
const https = (v: unknown): string | null => { const s = str(v); return s && /^https:\/\//.test(s) ? s : null; };
const visibilityOf = (v: unknown): VaultVisibility => (v === "public" || v === "followers" || v === "friends" ? v : "private");

/** Builds the visitor-safe item from a database row. Anything not copied here is dropped. */
export function toPublicVaultItem(row: Record<string, unknown>, extra: { ownerName?: string | null; askingCents?: number | null; hearts?: number | null; hearted?: boolean } = {}): PublicVaultItem | null {
  const id = str(row["id"]), ownerId = str(row["user_id"]), name = str(row["name"]);
  if (!id || !ownerId || !name || row["is_sold"] === true || row["is_demo"] === true) return null;
  const graded = row["is_graded"] === true && str(row["grader"]);
  return {
    id, ownerId, ownerName: extra.ownerName ?? null, name, imageUrl: str(row["image_url"]) ? recordMediaReference("vault", id) : null, category: str(row["category"]), condition: str(row["condition"]),
    grade: graded ? `${str(row["grader"])}${str(row["grade"]) ? ` ${str(row["grade"])}` : ""}` : null,
    set: str(row["tcg_set"]), number: str(row["tcg_number"]), year: str(row["tcg_year"]), rarity: str(row["rarity"]), description: str(row["description"]),
    visibility: visibilityOf(row["visibility"]), acceptsOffers: row["accept_offers"] === true, acceptsTrades: row["accept_trades"] === true,
    listingId: str(row["listed_listing_id"]),
    askingCents: typeof extra.askingCents === "number" && extra.askingCents > 0 ? Math.round(extra.askingCents) : null,
    hearts: typeof extra.hearts === "number" ? Math.max(0, Math.round(extra.hearts)) : null, hearted: extra.hearted === true, addedAt: str(row["created_at"]) ?? "",
  };
}

/**
 * A case-insensitive match for exactly this username. The characters a pattern treats specially are escaped,
 * never removed: removing them turned "card_fan" into "cardfan", so members with an underscore had an empty Vault.
 */
export function exactUsernamePattern(username: string): string {
  return username.replace(/[\\%_*]/g, (c) => (c === "*" ? "" : `\\${c}`));
}

/** True when an object, at any depth, carries a private Vault field. */
export function hasPrivateVaultField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPrivateVaultField);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([k, v]) => (VAULT_PRIVATE_FIELDS as readonly string[]).includes(k) || hasPrivateVaultField(v));
}

/** A readable category name taken from what members actually added ("pokemon" and "Pokémon" count as one). */
export function vaultCategoryKey(category: string | null): string {
  return (category ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() || "other";
}
export function vaultCategoryLabel(category: string | null): string {
  const raw = (category ?? "").replace(/[_-]+/g, " ").trim();
  if (!raw) return "Other";
  return raw.split(/\s+/).map((w) => (w.length <= 3 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}
/** The site-wide departments a Vault item can belong to: the Vault holds every kind of item, not only cards. */
export const VAULT_DEPARTMENTS = [
  { key: "collectibles", label: "Trading Cards & Collectibles" }, { key: "fashion", label: "Fashion" }, { key: "electronics", label: "Electronics" },
  { key: "gaming", label: "Gaming" }, { key: "music", label: "Music & Entertainment" }, { key: "sports_outdoors", label: "Sports & Outdoors" },
  { key: "home", label: "Home & Furniture" }, { key: "tools", label: "Tools & Equipment" }, { key: "automotive", label: "Automotive" }, { key: "business", label: "Business & Industrial" },
] as const;
export type VaultDepartment = (typeof VAULT_DEPARTMENTS)[number]["key"];
const DEPARTMENT_WORDS: [VaultDepartment, RegExp][] = [
  ["collectibles", /card|tcg|pokemon|magic|yu gi oh|one piece|lorcana|comic|coin|stamp|figure|toy|funko|memorabilia|autograph|collectible|antique|art/],
  ["fashion", /fashion|sneaker|shoe|cloth|apparel|watch|jewel|handbag|bag|streetwear|accessor/],
  ["electronics", /electronic|phone|laptop|computer|tablet|camera|audio|headphone|tv/],
  ["gaming", /gaming|video game|console|controller|playstation|xbox|nintendo/],
  ["music", /music|instrument|guitar|vinyl|record|movie|film|entertainment/],
  ["sports_outdoors", /sport|outdoor|camping|fitness|golf|bike|fishing|hunting/],
  ["home", /home|furniture|decor|kitchen|garden/],
  ["tools", /tool|equipment|hardware/],
  ["automotive", /auto|car|truck|vehicle|motorcycle/],
  ["business", /business|industrial|office/],
];
/** Which department an item's own category belongs to. An unrecognised category counts as a collectible. */
export function vaultDepartment(category: string | null): VaultDepartment {
  const key = vaultCategoryKey(category);
  const exact = VAULT_DEPARTMENTS.find((d) => d.key.replace(/_/g, " ") === key || vaultCategoryKey(d.label) === key);
  if (exact) return exact.key;
  const words = ` ${key} `;
  return DEPARTMENT_WORDS.find(([, re]) => new RegExp(`\\b(?:${re.source})`).test(words))?.[0] ?? "collectibles";
}

/** Categories that exist in these items, most items first; never a fixed list. */
export function vaultCategories(items: PublicVaultItem[]): { key: string; label: string; count: number }[] {
  const m = new Map<string, { key: string; label: string; count: number }>();
  for (const i of items) {
    const key = vaultCategoryKey(i.category);
    const hit = m.get(key);
    if (hit) hit.count++; else m.set(key, { key, label: vaultCategoryLabel(i.category), count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type VaultDiscovery = {
  recent: PublicVaultItem[]; acceptingOffers: PublicVaultItem[]; mostHearted: PublicVaultItem[];
  collections: { ownerId: string; ownerName: string | null; items: number; cover: string | null }[];
  categories: { key: string; label: string; count: number }[];
};

/** Homepage discovery groups. Only public items may be passed in; anything else is dropped again here. */
export function buildVaultDiscovery(items: PublicVaultItem[], perGroup = 10): VaultDiscovery {
  const open = items.filter((i) => i.visibility === "public");
  const byNewest = [...open].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const owners = new Map<string, { ownerId: string; ownerName: string | null; items: number; cover: string | null }>();
  for (const i of byNewest) {
    const o = owners.get(i.ownerId);
    if (o) { o.items++; o.cover ??= i.imageUrl; } else owners.set(i.ownerId, { ownerId: i.ownerId, ownerName: i.ownerName, items: 1, cover: i.imageUrl });
  }
  return {
    recent: byNewest.slice(0, perGroup),
    acceptingOffers: byNewest.filter((i) => i.acceptsOffers).slice(0, perGroup),
    mostHearted: [...open].filter((i) => (i.hearts ?? 0) > 0).sort((a, b) => (b.hearts ?? 0) - (a.hearts ?? 0) || b.addedAt.localeCompare(a.addedAt)).slice(0, perGroup),
    collections: [...owners.values()].filter((o) => o.ownerName).sort((a, b) => b.items - a.items).slice(0, 8),
    categories: vaultCategories(open),
  };
}

/** May this viewer be shown an offer button for this item? The owner's switch and the viewer's access both decide. */
export function canShowOfferButton(item: PublicVaultItem, viewerId: string | null): boolean {
  return item.acceptsOffers && !!viewerId && viewerId !== item.ownerId;
}
