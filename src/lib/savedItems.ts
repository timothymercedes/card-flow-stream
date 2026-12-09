// Private bookmarks in the Saved Center for the divisions that had none (Phase 2, requirement 12).
// Only the item's id is kept; the item's own page still decides whether the member may see it.
import type { SavedItemSource } from "./accountSync";
import type { SavedSource } from "./savedCenter";

/** Saved Center tab -> stored division. Marketplace hearts, show bookmarks and searches keep their own tables. */
export const TAB_SOURCE: Partial<Record<SavedSource, SavedItemSource>> = {
  hub: "hub", bazaar: "bazaar", vault: "vault", trade: "trade", posts: "post", reels: "reel",
};

/** Divisions whose items already carry a Save button; the others say so instead of pretending. */
export const SAVE_BUTTON_SOURCES: readonly SavedItemSource[] = ["hub", "bazaar", "vault", "trade", "post", "reel"];

export type SavedLink = { to: string; params?: Record<string, string>; search?: Record<string, string>; hash?: string };

/**
 * Where a saved item opens: always the exact item. A Vault item opens inside its owner's public Vault and a trade item starts a trade
 * with its owner, so both need the owner, which only a fresh public read of the item provides.
 */
export function savedItemLink(source: SavedItemSource, itemId: string, owner?: { id: string; username: string | null }): SavedLink | null {
  switch (source) {
    case "hub": return { to: "/market/$id", params: { id: itemId } };
    case "bazaar": return { to: "/bazaar/products/$id", params: { id: itemId } };
    case "reel": return { to: "/reels", search: { reel: itemId } };
    // A saved post opens on its own page; which kind of post it is comes from a fresh read (see savedPostLink).
    case "post": return { to: "/feed", hash: `post-${itemId}` };
    // The exact item inside its owner's public Vault, never just the owner's collection.
    case "vault": return owner?.username ? { to: "/vault/discover", search: { owner: owner.username, item: itemId } } : null;
    case "trade": return owner ? { to: "/trades", search: { to: owner.id, card: itemId } } : null;
  }
}

/** Newest first, one entry per item, limited to one division when given. */
export function savedIds(rows: readonly { source: SavedItemSource; item_id: string; created_at: string }[], source?: SavedItemSource) {
  const seen = new Set<string>();
  return [...rows].filter((r) => !source || r.source === source)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .filter((r) => { const k = `${r.source}:${r.item_id}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** The exact page of a saved Community post, once a fresh read has told which kind of post it is. */
export function savedPostLink(kind: "feed" | "personal", postId: string): SavedLink {
  return { to: "/post/$kind/$id", params: { kind: kind === "feed" ? "feed" : "profile", id: postId } };
}

/** A saved Reel is stored as "post:video"; anything else is not a Reel this app saved. */
export function savedReelParts(itemId: string): { postId: string; mediaId: string } | null {
  const m = /^([0-9a-f-]{36}):([0-9a-f-]{36})$/i.exec(itemId);
  return m ? { postId: m[1]!, mediaId: m[2]! } : null;
}
