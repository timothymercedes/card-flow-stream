// The device copies that follow the member's account (client-safe). Each store keeps working on the device
// exactly as before; useAccountSync mirrors it to the account when account saving is available.
import { activityKey, normalizeHistory } from "@/lib/activityHistory";
import type { SyncKind } from "@/lib/accountSync";
import { homeLayoutStorageKey, normalizeHomeLayout } from "@/lib/homeLayout";
import { navLayoutStorageKey, normalizeNavLayout } from "@/lib/navLayout";
import { normalizeShortcuts, shortcutsKey } from "@/lib/managementShortcuts";
import { normalizeSavedCollections } from "@/lib/savedCenter";
import { cleanRecent, recentSearchKey } from "@/lib/smartSearch";
import { APPEARANCE_CHANGED, appearanceStorageKey, normalizeAppearance } from "@/lib/siteAppearance";

export const savedCollectionsKey = (userId: string) => `pb.saved-collections.v1.${userId}`;
export const SAVED_COLLECTIONS_CHANGED = "pb:saved-collections-changed";

export type SyncStore = {
  kind: SyncKind;
  /** The window event the store's own hook fires after every change. */
  event: string;
  keys: (userId: string) => string[];
  /** Untrusted input (device or account) to the value the app accepts; one entry per key. */
  normalize: (values: unknown[]) => unknown[];
};

const single = (kind: SyncKind, event: string, key: (userId: string) => string, normalize: (v: unknown) => unknown): SyncStore =>
  ({ kind, event, keys: (userId) => [key(userId)], normalize: (values) => [normalize(values[0])] });

export const SYNC_STORES: SyncStore[] = [
  single("home_layout", "pb:home-layout-changed", homeLayoutStorageKey, normalizeHomeLayout),
  single("nav_layout", "pb:nav-layout-changed", navLayoutStorageKey, normalizeNavLayout),
  single("saved_collections", SAVED_COLLECTIONS_CHANGED, savedCollectionsKey, normalizeSavedCollections),
  single("appearance", APPEARANCE_CHANGED, appearanceStorageKey, normalizeAppearance),
  single("activity", "pb:activity-history-changed", activityKey, normalizeHistory),
  // Management Center Quick Access, recent tools and recent searches: a staff member's own, on every device they sign in on.
  single("mgmt_shortcuts", "pb:mgmt-shortcuts-changed", shortcutsKey, normalizeShortcuts),
  { kind: "recent_searches", event: "pb:recent-searches-changed", keys: () => [recentSearchKey("global"), recentSearchKey("market")], normalize: (values) => [cleanRecent(values[0]), cleanRecent(values[1])] },
];

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

/** What the device holds for a store, or null when it holds nothing for it. */
export function readDevice(store: SyncStore, userId: string, storage: Storage): unknown[] | null {
  const raw = store.keys(userId).map((key) => { try { return storage.getItem(key); } catch { return null; } });
  if (raw.every((value) => value === null)) return null;
  return store.normalize(raw.map((value) => { try { return value === null ? null : JSON.parse(value); } catch { return null; } }));
}

/** Puts an account copy on the device; anything malformed is normalized away first. Returns what was written. */
export function writeDevice(store: SyncStore, userId: string, payload: unknown, storage: Storage): unknown[] {
  const values = store.normalize(accountToValues(store, payload));
  store.keys(userId).forEach((key, index) => { try { storage.setItem(key, JSON.stringify(values[index])); } catch { /* the device copy is optional */ } });
  return values;
}

/** Account rows are one record or list per kind: a single-key store keeps its value, a multi-key store a list of values. */
export const valuesToAccount = (store: SyncStore, userId: string, values: unknown[]): unknown => (store.keys(userId).length === 1 ? values[0] : { values });
export function accountToValues(store: SyncStore, payload: unknown): unknown[] {
  if (store.kind !== "recent_searches") return [payload];
  const list = (payload as { values?: unknown } | null)?.values;
  return Array.isArray(list) ? list : [];
}
