// Member-chosen navigation (Phase 2, requirement 4): the four phone shortcuts between Home and More, and
// Pinned Favorites. Home and More are never part of this and always stay on the bar. Presentation only:
// a shortcut or pin grants access to nothing — each page still checks who may open it.
import { myProfilePath, type NavGroup, type NavItem } from "@/lib/navConfig";

export const NAV_SHORTCUT_KEYS = ["live", "market", "community", "chat", "vault", "profile", "trade", "store", "bazaar"] as const;
export type NavShortcutKey = (typeof NAV_SHORTCUT_KEYS)[number];

export const NAV_SHORTCUT_LABEL: Record<NavShortcutKey, string> = {
  live: "Live", market: "Market", community: "Community", chat: "Chat", vault: "Vault", profile: "Profile", trade: "PB Trade", store: "PB Store", bazaar: "PB Bazaar",
};
const SHORTCUT_TO: Record<Exclude<NavShortcutKey, "profile">, string> = {
  live: "/live", market: "/market", community: "/feed", chat: "/messages", vault: "/vault", trade: "/trades", store: "/shop", bazaar: "/bazaar",
};

export const SHORTCUT_SLOTS = 4;
export const MAX_PINS = 8;
export const DEFAULT_SHORTCUTS: readonly NavShortcutKey[] = ["live", "market", "community", "chat"];

export type NavLayout = { shortcuts: NavShortcutKey[]; pins: string[] };
export const DEFAULT_NAV_LAYOUT: NavLayout = { shortcuts: [...DEFAULT_SHORTCUTS], pins: [] };

const isShortcut = (v: unknown): v is NavShortcutKey => typeof v === "string" && (NAV_SHORTCUT_KEYS as readonly string[]).includes(v);

/** Cleans a saved choice: always exactly four different valid shortcuts (gaps filled from the default order) and a short list of pins. */
export function normalizeNavLayout(saved: unknown): NavLayout {
  const raw = (saved && typeof saved === "object" ? saved : {}) as { shortcuts?: unknown; pins?: unknown };
  const shortcuts: NavShortcutKey[] = [];
  for (const k of Array.isArray(raw.shortcuts) ? raw.shortcuts : []) if (isShortcut(k) && !shortcuts.includes(k) && shortcuts.length < SHORTCUT_SLOTS) shortcuts.push(k);
  for (const k of [...DEFAULT_SHORTCUTS, ...NAV_SHORTCUT_KEYS]) if (shortcuts.length < SHORTCUT_SLOTS && !shortcuts.includes(k)) shortcuts.push(k);
  const pins: string[] = [];
  for (const k of Array.isArray(raw.pins) ? raw.pins : []) if (typeof k === "string" && k.length <= 40 && !pins.includes(k) && pins.length < MAX_PINS) pins.push(k);
  return { shortcuts, pins };
}

/** Puts a shortcut in a slot. Choosing one that is already on the bar swaps the two, so the bar never shows a shortcut twice. */
export function setShortcut(layout: NavLayout, slot: number, key: NavShortcutKey): NavLayout {
  if (slot < 0 || slot >= SHORTCUT_SLOTS) return layout;
  const shortcuts = [...layout.shortcuts];
  const current = shortcuts[slot];
  const other = shortcuts.indexOf(key);
  if (current === undefined || other === slot) return layout;
  if (other >= 0) shortcuts[other] = current;
  shortcuts[slot] = key;
  return { ...layout, shortcuts };
}

/** The phone bar: Home first, then the member's four shortcuts. The More button follows and is not a link. */
export function bottomTabs(layout: NavLayout, who: { signedIn: boolean; username: string | null | undefined }): NavItem[] {
  return [
    { key: "home", label: "Home", to: "/" },
    ...layout.shortcuts.map((k) => ({ key: k, label: NAV_SHORTCUT_LABEL[k], to: k === "profile" ? myProfilePath(who.signedIn, who.username) : SHORTCUT_TO[k] })),
  ];
}

/** Adds or removes a pin. A ninth pin is refused so the list stays short. */
export function togglePin(layout: NavLayout, key: string): { layout: NavLayout; full: boolean } {
  if (layout.pins.includes(key)) return { layout: { ...layout, pins: layout.pins.filter((k) => k !== key) }, full: false };
  if (layout.pins.length >= MAX_PINS) return { layout, full: true };
  return { layout: { ...layout, pins: [...layout.pins, key] }, full: false };
}

/** Pages that manage the layout itself are not offered as pins. */
const NOT_PINNABLE = new Set(["pinned"]);
export const pinnableItems = (groups: NavGroup[]): NavItem[] => groups.flatMap((g) => g.items).filter((i) => !NOT_PINNABLE.has(i.key));

/** The member's pins that they can still open, in the order they pinned them (a seller tool disappears if they stop being a seller). */
export function pinnedItems(layout: NavLayout, groups: NavGroup[]): NavItem[] {
  const all = new Map(pinnableItems(groups).map((i) => [i.key, i]));
  return layout.pins.flatMap((k) => { const i = all.get(k); return i ? [i] : []; });
}

export const navLayoutStorageKey = (userId: string) => `pb-nav-layout-${userId}`;
