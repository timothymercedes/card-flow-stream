/**
 * Homepage content distribution (pure). Each Home section offers its eligible items in its own ranking
 * order; an item already placed in a section that has priority is skipped while enough other eligible
 * items exist. Repeats are used only to keep a section from looking empty, never inside one section.
 * Identity is the inventory record (and the same seller's identical re-listing), never the product name
 * alone, so two sellers offering the same product are two different items.
 */
export const HOME_MIN_FILL = 4;

export function pickUnique<T>(items: readonly T[], keysOf: (item: T) => string[], taken: ReadonlySet<string>, limit: number, minFill = HOME_MIN_FILL): T[] {
  const seen = new Set<string>(), fresh: T[] = [], repeats: T[] = [];
  for (const item of items) {
    const keys = keysOf(item).filter(Boolean);
    if (keys.some((k) => seen.has(k))) continue; // never twice in one section
    keys.forEach((k) => seen.add(k));
    (keys.some((k) => taken.has(k)) ? repeats : fresh).push(item);
  }
  if (fresh.length >= Math.min(limit, minFill)) return fresh.slice(0, limit);
  return [...fresh, ...repeats].slice(0, Math.min(limit, minFill));
}

/** A listing's identity for Home: its own record, plus the same seller's identical copy of it. */
export function listingKeys(l: { id: string; seller_id?: string | null; title?: string | null; image_url?: string | null }): string[] {
  const keys = [`listing:${l.id}`];
  if (l.seller_id && l.title) keys.push(`product:${l.seller_id}|${l.title.trim().toLowerCase().replace(/\s+/g, " ")}|${l.image_url ?? ""}`);
  return keys;
}

/** Which sections place their content first. A section only avoids what earlier sections in this list show. */
export const HOME_CLAIM_ORDER = ["community", "trending", "market", "hub", "recommended", "vault"] as const;
export type HomeClaimSection = (typeof HOME_CLAIM_ORDER)[number];
export type HomeClaims = Partial<Record<HomeClaimSection, string[]>>;

export function takenBefore(claims: HomeClaims, section: HomeClaimSection): Set<string> {
  const out = new Set<string>();
  for (const s of HOME_CLAIM_ORDER) { if (s === section) break; for (const k of claims[s] ?? []) out.add(k); }
  return out;
}
