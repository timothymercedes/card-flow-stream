// Homepage sections and their approved default order (Phase 2, requirement 3, with the owner's Dec 8 2026
// adjustment: Stories is a compact row above Community, not a full-sized section). Members may reorder
// and hide them; the default list itself must never gain or lose a section without owner approval.
export const HOME_SECTION_KEYS = ["stories", "community", "trending", "live", "reels", "sold", "recommended"] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];

export const HOME_SECTION_LABEL: Record<HomeSectionKey, string> = {
  stories: "Stories",
  community: "Community",
  trending: "Trending",
  live: "Live Now",
  reels: "Reels",
  sold: "Recently Sold",
  recommended: "Recommended For You",
};

export type HomeLayout = { order: HomeSectionKey[]; hidden: HomeSectionKey[] };

export const DEFAULT_HOME_LAYOUT: HomeLayout = { order: [...HOME_SECTION_KEYS], hidden: [] };

const isKey = (v: unknown): v is HomeSectionKey => typeof v === "string" && (HOME_SECTION_KEYS as readonly string[]).includes(v);

/** Cleans a saved layout: unknown or repeated sections are dropped and any missing one is put back in its default place. */
export function normalizeHomeLayout(saved: unknown): HomeLayout {
  const raw = (saved && typeof saved === "object" ? saved : {}) as { order?: unknown; hidden?: unknown };
  const order: HomeSectionKey[] = [];
  for (const k of Array.isArray(raw.order) ? raw.order : []) if (isKey(k) && !order.includes(k)) order.push(k);
  for (const k of HOME_SECTION_KEYS) if (!order.includes(k)) order.push(k);
  const hidden: HomeSectionKey[] = [];
  for (const k of Array.isArray(raw.hidden) ? raw.hidden : []) if (isKey(k) && !hidden.includes(k)) hidden.push(k);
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
