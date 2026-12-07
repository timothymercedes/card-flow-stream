import { REEL_CATEGORY_LIST } from "./reelCategories";

/**
 * A member's chosen Reel interests. They are optional, changeable at any time and private: they are kept
 * on the member's own device, are never sent to the server, never appear on a profile and are used for
 * nothing except ordering that member's own For You feed. (The account's profile row is readable by
 * administrators, so political or religious choices are deliberately not stored there.)
 */
export const REEL_INTEREST_LIMIT = 60;
const KNOWN = new Set(REEL_CATEGORY_LIST.map((c) => c.key));

export function normalizeInterests(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is string => typeof v === "string" && KNOWN.has(v)))].slice(0, REEL_INTEREST_LIMIT);
}
export function toggleInterest(list: readonly string[], key: string): string[] {
  if (!KNOWN.has(key)) return [...list];
  return list.includes(key) ? list.filter((k) => k !== key) : normalizeInterests([...list, key]);
}
/** One list per account on this device, so a second person signing in here never inherits the first one's choices. */
export const interestStorageKey = (userId: string | null | undefined) => `pb-reel-interests:${userId ?? "guest"}`;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function readInterests(store: Store | null, userId: string | null | undefined): string[] {
  try { return normalizeInterests(JSON.parse(store?.getItem(interestStorageKey(userId)) ?? "[]")); } catch { return []; }
}
export function writeInterests(store: Store | null, userId: string | null | undefined, list: readonly string[]): string[] {
  const clean = normalizeInterests([...list]);
  try { if (clean.length) store?.setItem(interestStorageKey(userId), JSON.stringify(clean)); else store?.removeItem(interestStorageKey(userId)); } catch { /* private browsing: choices last for this visit only */ }
  return clean;
}
