// Homepage sections and their approved default order (owner instruction Dec 11 2026: Stories, Live Now,
// Community, Reels, Trending Marketplace, Marketplace, PB Store, Public Vault, Recently Sold, PB Bazaar,
// Recommended For You; Upcoming Shows and PB Trade stay available in Appearance & Layout, hidden by default).
// Reels stays a section of its own right after Community (owner instruction Dec 9 2026: never combined).
// Each section has a visible title. Members may reorder and hide sections; the
// default list itself must never gain or lose a section without owner approval.
export const HOME_SECTION_KEYS = ["stories", "live", "community", "reels", "trending", "market", "hub", "vault", "sold", "bazaar", "recommended", "upcoming", "trade"] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];

export const HOME_SECTION_LABEL: Record<HomeSectionKey, string> = {
  stories: "Stories",
  community: "Community",
  reels: "Reels",
  trending: "Trending Marketplace",
  live: "Live Now",
  upcoming: "Upcoming Shows",
  market: "Marketplace",
  hub: "PB Store",
  bazaar: "PB Bazaar",
  trade: "PB Trade",
  sold: "Recently Sold",
  recommended: "Recommended For You",
  vault: "Public Vault",
};

/** What an empty section says. A section with nothing to show stays on Home with this line; nothing is ever made up to fill it. */
export const HOME_EMPTY_TEXT: Record<HomeSectionKey, string> = {
  stories: "Share your first Story.",
  community: "Connect with the PullBid Live community.",
  reels: "Short videos from members will appear here.",
  trending: "No active promotions right now.",
  live: "No live shows at the moment.",
  upcoming: "No shows are scheduled yet.",
  market: "New listings will appear here.",
  hub: "New products coming soon.",
  bazaar: "New PB Bazaar products will appear here.",
  trade: "Items open for trade will appear here.",
  sold: "Recent sales will appear here.",
  recommended: "Explore more to discover personalized recommendations.",
  vault: "Discover collections shared by our community.",
};

export type HomeLayout = { order: HomeSectionKey[]; hidden: HomeSectionKey[] };

export const DEFAULT_HIDDEN_HOME_SECTIONS: readonly HomeSectionKey[] = ["upcoming", "trade"];

export const DEFAULT_HOME_LAYOUT: HomeLayout = { order: [...HOME_SECTION_KEYS], hidden: [...DEFAULT_HIDDEN_HOME_SECTIONS] };

/**
 * Default orders the owner has since replaced. A saved layout still in one of these orders was never
 * rearranged by the member, so it follows the current default; any other saved order is the member's own.
 */
const EARLIER_DEFAULT_ORDERS: readonly (readonly HomeSectionKey[])[] = [
  ["stories", "community", "reels", "trending", "live", "upcoming", "market", "hub", "bazaar", "trade", "sold", "recommended", "vault"],
];

const isKey = (v: unknown): v is HomeSectionKey => typeof v === "string" && (HOME_SECTION_KEYS as readonly string[]).includes(v);

/**
 * Cleans a saved layout: unknown, retired or repeated sections are dropped, and a section the member's
 * saved layout does not know yet is placed right after the section that precedes it by default, so an
 * older saved layout keeps the member's own order and still gains the new sections where they belong.
 * A layout the member never rearranged (still in an earlier default order) takes the current default
 * order and keeps the member's own hidden sections.
 */
export function normalizeHomeLayout(saved: unknown): HomeLayout {
  if (!saved || typeof saved !== "object") return { order: [...HOME_SECTION_KEYS], hidden: [...DEFAULT_HIDDEN_HOME_SECTIONS] };
  const raw = saved as { order?: unknown; hidden?: unknown };
  const hasOrder = Array.isArray(raw.order);
  const hasHidden = Array.isArray(raw.hidden);
  if (!hasOrder && !hasHidden) return { order: [...HOME_SECTION_KEYS], hidden: [...DEFAULT_HIDDEN_HOME_SECTIONS] };
  const order: HomeSectionKey[] = [];
  for (const k of hasOrder ? (raw.order as unknown[]) : []) if (isKey(k) && !order.includes(k)) order.push(k);
  HOME_SECTION_KEYS.forEach((k, i) => {
    if (order.includes(k)) return;
    const before = HOME_SECTION_KEYS.slice(0, i).reverse().find((p) => order.includes(p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, k);
  });
  const hidden: HomeSectionKey[] = [];
  for (const k of hasHidden ? (raw.hidden as unknown[]) : DEFAULT_HIDDEN_HOME_SECTIONS) if (isKey(k) && !hidden.includes(k)) hidden.push(k);
  if (EARLIER_DEFAULT_ORDERS.some((earlier) => earlier.join() === order.join())) {
    const merged = [...hidden];
    for (const k of DEFAULT_HIDDEN_HOME_SECTIONS) if (!merged.includes(k)) merged.push(k);
    return { order: [...HOME_SECTION_KEYS], hidden: merged };
  }
  return { order, hidden };
}

/** Sections to show, in the member's order. */
export function visibleHomeSections(layout: HomeLayout): HomeSectionKey[] {
  return layout.order.filter((k) => !layout.hidden.includes(k));
}

/** Moves one section up (-1) or down (+1); the ends stay where they are. */
export function moveHomeSection(layout: HomeLayout, key: HomeSectionKey, step: -1 | 1): HomeLayout {
  const from = layout.order.indexOf(key);
  const to = from + step;
  if (from < 0 || to < 0 || to >= layout.order.length) return layout;
  const order = [...layout.order];
  const other = order[to];
  if (!other) return layout;
  order[to] = key;
  order[from] = other;
  return { ...layout, order };
}

export function setHomeSectionHidden(layout: HomeLayout, key: HomeSectionKey, hide: boolean): HomeLayout {
  const hidden = layout.hidden.filter((k) => k !== key);
  return { ...layout, hidden: hide ? [...hidden, key] : hidden };
}

export const homeLayoutStorageKey = (userId: string) => `pb-home-layout-${userId}`;
