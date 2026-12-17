// Member-chosen navigation (Phase 2, requirement 4): the four phone shortcuts between Home and More, and
// Pinned Favorites. Home and More are never part of this and always stay on the bar. Presentation only:
// a shortcut or pin grants access to nothing — each page still checks who may open it.
import { myProfilePath, type NavGroup, type NavItem } from "@/lib/navConfig";

// "store" is the PB Hub tab (its saved key is kept so nobody's chosen tab disappears); "pbstore" is PB Store, the company trading card store.
export const NAV_SHORTCUT_KEYS = ["live", "market", "community", "chat", "vault", "profile", "trade", "pbstore", "store", "bazaar"] as const;
export type NavShortcutKey = (typeof NAV_SHORTCUT_KEYS)[number];

export const NAV_SHORTCUT_LABEL: Record<NavShortcutKey, string> = {
  live: "Live", market: "Market", community: "Community", chat: "Chat", vault: "Vault", profile: "Profile", trade: "PB Trade", pbstore: "PB Store", store: "PB Hub", bazaar: "PB Bazaar",
};
const SHORTCUT_TO: Record<Exclude<NavShortcutKey, "profile">, string> = {
  live: "/live", market: "/market", community: "/feed", chat: "/messages", vault: "/vault", trade: "/trades", pbstore: "/shop", store: "/pb-hub", bazaar: "/bazaar",
};

export const SHORTCUT_SLOTS = 4;
export const MAX_PINS = 8;
export const DEFAULT_SHORTCUTS: readonly NavShortcutKey[] = ["live", "market", "community", "chat"];

// Desktop top bar: Home always comes first and the More menu always follows; the member chooses and orders the links between.
// A link switched off here is not lost — it moves into the top bar's More menu.
export const DESKTOP_LINK_KEYS = ["live", "market", "pbstore", "store", "bazaar", "community", "vault", "chat"] as const;
export type DesktopLinkKey = (typeof DESKTOP_LINK_KEYS)[number];
export const DESKTOP_LINK_TO: Record<DesktopLinkKey, string> = { live: "/live", market: "/market", pbstore: "/shop", store: "/pb-hub", bazaar: "/bazaar", community: "/feed", vault: "/vault", chat: "/messages" };
export const DESKTOP_LINK_LABEL: Record<DesktopLinkKey, string> = { live: "Live", market: "Market", pbstore: "PB Store", store: "PB Hub", bazaar: "PB Bazaar", community: "Community", vault: "Vault", chat: "Chat" };
// Owner order (Dec 9 2026, Vault added the same day; PB Store added Dec 17 2026 and shown only once the Owner opens it): Home, Live, Market, PB Store, PB Hub, PB Bazaar, Community, Vault, Chat, More. A member's own saved choice is never reset.
export const DEFAULT_DESKTOP_LINKS: readonly DesktopLinkKey[] = ["live", "market", "pbstore", "store", "bazaar", "community", "vault", "chat"];
export const MAX_DESKTOP_LINKS = 8;

// More menu: the approved groups, in the member's order. No group can be removed.
export const MORE_GROUP_KEYS = ["personal", "collect", "shopping", "selling", "community", "account"] as const;
export type MoreGroupKey = (typeof MORE_GROUP_KEYS)[number];

export type NavLayout = { shortcuts: NavShortcutKey[]; pins: string[]; desktop: DesktopLinkKey[]; groups: MoreGroupKey[] };
export const DEFAULT_NAV_LAYOUT: NavLayout = { shortcuts: [...DEFAULT_SHORTCUTS], pins: [], desktop: [...DEFAULT_DESKTOP_LINKS], groups: [...MORE_GROUP_KEYS] };

const isShortcut = (v: unknown): v is NavShortcutKey => typeof v === "string" && (NAV_SHORTCUT_KEYS as readonly string[]).includes(v);

/** Cleans a saved choice: always exactly four different valid shortcuts (gaps filled from the default order) and a short list of pins. */
export function normalizeNavLayout(saved: unknown): NavLayout {
  const raw = (saved && typeof saved === "object" ? saved : {}) as { shortcuts?: unknown; pins?: unknown; desktop?: unknown; groups?: unknown };
  const shortcuts: NavShortcutKey[] = [];
  for (const k of Array.isArray(raw.shortcuts) ? raw.shortcuts : []) if (isShortcut(k) && !shortcuts.includes(k) && shortcuts.length < SHORTCUT_SLOTS) shortcuts.push(k);
  for (const k of [...DEFAULT_SHORTCUTS, ...NAV_SHORTCUT_KEYS]) if (shortcuts.length < SHORTCUT_SLOTS && !shortcuts.includes(k)) shortcuts.push(k);
  const pins: string[] = [];
  for (const k of Array.isArray(raw.pins) ? raw.pins : []) if (typeof k === "string" && k.length <= 40 && !pins.includes(k) && pins.length < MAX_PINS) pins.push(k);
  // A saved desktop list is kept as chosen (even empty: Home and More still remain); with none saved the default applies.
  let desktop: DesktopLinkKey[] = [...DEFAULT_DESKTOP_LINKS];
  if (Array.isArray(raw.desktop)) {
    desktop = [];
    for (const k of raw.desktop) if (typeof k === "string" && (DESKTOP_LINK_KEYS as readonly string[]).includes(k) && !desktop.includes(k as DesktopLinkKey) && desktop.length < MAX_DESKTOP_LINKS) desktop.push(k as DesktopLinkKey);
  }
  const groups: MoreGroupKey[] = [];
  for (const k of Array.isArray(raw.groups) ? raw.groups : []) if (typeof k === "string" && (MORE_GROUP_KEYS as readonly string[]).includes(k) && !groups.includes(k as MoreGroupKey)) groups.push(k as MoreGroupKey);
  for (const k of MORE_GROUP_KEYS) if (!groups.includes(k)) groups.push(k);
  return { shortcuts, pins, desktop, groups };
}

/** Moves one entry of a list up (-1) or down (+1); the ends stay where they are. */
export function moveInList<T>(list: readonly T[], item: T, step: -1 | 1): T[] {
  const from = list.indexOf(item), to = from + step;
  const out = [...list];
  const a = out[from], b = out[to];
  if (from < 0 || to < 0 || to >= out.length || a === undefined || b === undefined) return out;
  out[from] = b; out[to] = a;
  return out;
}

/** Shows or hides a desktop link. A seventh link is refused so the top bar never overflows. */
export function setDesktopLink(layout: NavLayout, key: DesktopLinkKey, show: boolean): { layout: NavLayout; full: boolean } {
  const without = layout.desktop.filter((k) => k !== key);
  if (!show) return { layout: { ...layout, desktop: without }, full: false };
  if (layout.desktop.includes(key)) return { layout, full: false };
  if (without.length >= MAX_DESKTOP_LINKS) return { layout, full: true };
  return { layout: { ...layout, desktop: [...without, key] }, full: false };
}

/** The More menu groups in the member's order; a group the member's list does not name keeps its default place at the end. */
export function orderGroups<T extends { key: string }>(groups: T[], order: readonly string[]): T[] {
  const rank = (g: T) => { const i = order.indexOf(g.key); return i < 0 ? order.length : i; };
  return groups.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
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
export function bottomTabs(layout: NavLayout, who: { signedIn: boolean; username: string | null | undefined; /** PB Store is shown only once the Owner has opened it; the saved choice is kept. */ pbStoreOpen?: boolean }): NavItem[] {
  // While PB Store is closed its slot is filled with the next shortcut not already on the bar; the saved choice is untouched.
  const shown: NavShortcutKey[] = layout.shortcuts.filter((k) => k !== "pbstore" || who.pbStoreOpen === true);
  for (const k of [...DEFAULT_SHORTCUTS, ...NAV_SHORTCUT_KEYS]) if (shown.length < layout.shortcuts.length && k !== "pbstore" && !shown.includes(k)) shown.push(k);
  return [
    { key: "home", label: "Home", to: "/" },
    ...shown.map((k) => ({ key: k, label: NAV_SHORTCUT_LABEL[k], to: k === "profile" ? myProfilePath(who.signedIn, who.username) : SHORTCUT_TO[k] })),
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
