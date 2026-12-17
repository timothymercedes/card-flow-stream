import { DEFAULT_DISCOVERY, discoveryAllowed } from "./discoveryPreferences";
/**
 * Recommended For You across every division (pure, client-safe).
 * Takes items that are already public and available (each source applies its own privacy and
 * availability rules before anything reaches this file) and decides only the order: the member's
 * interests first, every division given its turn, no owner filling the row, and nothing from a topic
 * the member excluded.
 */
export const REC_KINDS = ["marketplace", "hub", "bazaar", "vault", "live", "flex", "reel"] as const;
export type RecKind = (typeof REC_KINDS)[number];
export const REC_KIND_LABEL: Record<RecKind, string> = {
  marketplace: "Marketplace", hub: "PB Store", bazaar: "PB Bazaar", vault: "Public Vault", live: "Live Auction", flex: "Flex Live", reel: "Reel",
};
export type RecItem = {
  id: string; kind: RecKind; title: string; imageUrl: string | null; detail: string | null; ownerId: string | null;
  /** Category, department and hashtag keys this item belongs to, lower-case. */
  topics: string[];
};

const norm = (v: string) => v.trim().toLowerCase().replace(/^#/, "");
const hash = (text: string, seed: number) => { let h = (seed | 0) ^ 0x811c9dc5; for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); h ^= h >>> 13; } return h >>> 0; };

export function mixRecommended(items: RecItem[], opts: { interests?: readonly string[]; excludedTopics?: readonly string[]; skipIds?: readonly string[]; limit?: number; perOwner?: number; seed?: number } = {}): RecItem[] {
  const limit = Math.max(1, opts.limit ?? 10), perOwner = Math.max(1, opts.perOwner ?? 2), seed = opts.seed ?? 0;
  const interests = new Set((opts.interests ?? []).map(norm)), skip = new Set(opts.skipIds ?? []);
  const preferences = { ...DEFAULT_DISCOVERY, exclusions: [...(opts.excludedTopics ?? [])] };
  const seen = new Set<string>();
  const pool = items.filter((i) => {
    const key = `${i.kind}:${i.id}`;
    if (seen.has(key) || skip.has(i.id) || !discoveryAllowed(preferences, i.title, i.topics)) return false;
    seen.add(key); return true;
  });
  const matches = (i: RecItem) => i.topics.some((t) => interests.has(norm(t)));
  // Within a division: interest matches first, then a rotation that changes with the seed.
  const byKind = new Map<RecKind, RecItem[]>();
  for (const kind of REC_KINDS) {
    const list = pool.filter((i) => i.kind === kind).sort((a, b) => Number(matches(b)) - Number(matches(a)) || hash(a.id, seed) - hash(b.id, seed) || a.id.localeCompare(b.id));
    if (list.length) byKind.set(kind, list);
  }
  // Divisions take turns; a division holding an interest match goes before one that does not.
  const out: RecItem[] = [], owners = new Map<string, number>();
  while (out.length < limit && byKind.size) {
    const firstMatches = (kind: RecKind) => { const first = byKind.get(kind)?.[0]; return first ? Number(matches(first)) : 0; };
    const round = [...byKind.keys()].sort((a, b) => firstMatches(b) - firstMatches(a) || REC_KINDS.indexOf(a) - REC_KINDS.indexOf(b));
    for (const kind of round) {
      if (out.length >= limit) break;
      const list = byKind.get(kind);
      if (!list) continue;
      let next: RecItem | undefined;
      while ((next = list.shift())) { if (!next.ownerId || (owners.get(next.ownerId) ?? 0) < perOwner) break; }
      if (!list.length) byKind.delete(kind);
      if (!next) continue;
      if (next.ownerId) owners.set(next.ownerId, (owners.get(next.ownerId) ?? 0) + 1);
      out.push(next);
    }
  }
  return out;
}
