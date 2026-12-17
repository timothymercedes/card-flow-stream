// Saved Center sources and private, device-local collection rules.
// Account synchronization is intentionally separate and remains off until its database release is approved.
export const SAVED_SOURCES = [
  "all", "marketplace", "hub", "bazaar", "vault", "trade", "posts", "reels", "shows", "searches", "collections",
] as const;
export type SavedSource = (typeof SAVED_SOURCES)[number];

export const SAVED_SOURCE_LABEL: Record<SavedSource, string> = {
  all: "All",
  marketplace: "Marketplace",
  hub: "PB Store",
  bazaar: "PB Bazaar",
  vault: "Vault",
  trade: "PB Trade",
  posts: "Community posts",
  reels: "Reels",
  shows: "Live shows",
  searches: "Saved searches",
  collections: "Collections",
};

export function isSavedSource(value: unknown): value is SavedSource {
  return typeof value === "string" && (SAVED_SOURCES as readonly string[]).includes(value);
}

export type SavedCollection = { id: string; name: string; itemKeys: string[] };
export const MAX_COLLECTIONS = 30;
export const MAX_COLLECTION_ITEMS = 500;

export const COLLECTION_ITEM_KINDS = ['marketplace', 'show', 'search', 'hub', 'bazaar', 'vault', 'trade', 'post', 'reel'] as const;
export type CollectionItemKind = typeof COLLECTION_ITEM_KINDS[number];

export function savedItemKey(kind: CollectionItemKind, id: string): string {
  return `${kind}:${id}`;
}

export function createSavedCollection(existing: SavedCollection[], name: string, id: string): SavedCollection[] {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) throw new Error("Give your collection a name.");
  if (existing.length >= MAX_COLLECTIONS) throw new Error(`You can create up to ${MAX_COLLECTIONS} collections.`);
  if (existing.some((collection) => collection.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error("You already have a collection with that name.");
  }
  return [...existing, { id, name: clean, itemKeys: [] }];
}

export function toggleSavedCollectionItem(collections: SavedCollection[], collectionId: string, itemKey: string): SavedCollection[] {
  return collections.map((collection) => {
    if (collection.id !== collectionId) return collection;
    if (collection.itemKeys.includes(itemKey)) {
      return { ...collection, itemKeys: collection.itemKeys.filter((key) => key !== itemKey) };
    }
    if (collection.itemKeys.length >= MAX_COLLECTION_ITEMS) return collection;
    return { ...collection, itemKeys: [...collection.itemKeys, itemKey] };
  });
}

export function removeSavedCollection(collections: SavedCollection[], collectionId: string): SavedCollection[] {
  return collections.filter((collection) => collection.id !== collectionId);
}

/** Storage is untrusted input: discard malformed entries and cap local data instead of rendering it. */
export function normalizeSavedCollections(value: unknown): SavedCollection[] {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>();
  const result: SavedCollection[] = [];
  for (const candidate of value.slice(0, MAX_COLLECTIONS)) {
    if (!candidate || typeof candidate !== "object") continue;
    const row = candidate as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string" || !Array.isArray(row.itemKeys)) continue;
    const name = row.name.trim().replace(/\s+/g, " ").slice(0, 40);
    const id = row.id.slice(0, 80);
    if (!id || !name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    result.push({
      id,
      name,
      itemKeys: [...new Set(row.itemKeys.filter((key): key is string => typeof key === "string" && /^(marketplace|show|search|hub|bazaar|vault|trade|post|reel):[A-Za-z0-9-]{1,80}$/.test(key)))].slice(0, MAX_COLLECTION_ITEMS),
    });
  }
  return result;
}
