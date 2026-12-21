// Posts the Owner asked to show first in the Home Community section and at the top of the Community Feed for a
// limited time. Being first never changes who may see a post: it is shown first only to people its own audience
// setting already allows, and it returns to its normal place by itself when the time is up.
export type FeaturedPost = { id: string; until: string };

export const FEATURED_POSTS: readonly FeaturedPost[] = [
  // Owner request, Dec 21 2026 02:32 UTC: the team picture ("Small team, big dreams!"), first for two weeks.
  { id: "786838e0-5f9c-4ba4-be6d-66886f2d65de", until: "2027-01-04T02:32:00Z" },
];

export function activeFeaturedIds(now: number, list: readonly FeaturedPost[] = FEATURED_POSTS): string[] {
  return list.filter((f) => new Date(f.until).getTime() > now).map((f) => f.id);
}

/** Moves featured items to the front, keeping every other item in the order it already had. */
export function featuredFirst<T>(items: readonly T[], idOf: (item: T) => string | null | undefined, now: number, list: readonly FeaturedPost[] = FEATURED_POSTS): T[] {
  const ids = activeFeaturedIds(now, list);
  if (!ids.length) return [...items];
  const rank = (item: T) => { const i = ids.indexOf(idOf(item) ?? ""); return i < 0 ? ids.length : i; };
  return items.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index).map((x) => x.item);
}
