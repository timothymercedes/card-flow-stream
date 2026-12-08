// Smart Search and Autocomplete (Phase 2, requirement 5): the pure rules shared by Global Search (top bar) and
// Marketplace Search (Marketplace hero). Suggestions are built only from reads that already apply the
// platform's own visibility rules, so nothing private, blocked or restricted can be suggested here.
import { MARKET_DEPARTMENTS } from "@/lib/marketplaceDepartments";

export type SearchScope = "global" | "market";

/** Device keys for recent searches. Global keeps the key the search page already used, so its history carries over. */
export const recentSearchKey = (scope: SearchScope) => (scope === "global" ? "pbl_recent_searches" : "pb-recent-search-market");
export const MAX_RECENT = 8;

export function cleanRecent(saved: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(saved) ? saved : []) {
    const t = typeof v === "string" ? v.trim().slice(0, 200) : "";
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase()) && out.length < MAX_RECENT) out.push(t);
  }
  return out;
}
export const addRecent = (list: string[], term: string) => cleanRecent([term, ...list]);
export const removeRecent = (list: string[], term: string) => list.filter((t) => t.toLowerCase() !== term.trim().toLowerCase());

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const searchWords = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Edits needed to turn one word into the other; swapping two neighbouring letters counts as one. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1, cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i++) for (let j = 1; j < cols; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    let v = Math.min((d[i - 1]?.[j] ?? 0) + 1, (d[i]?.[j - 1] ?? 0) + 1, (d[i - 1]?.[j - 1] ?? 0) + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, (d[i - 2]?.[j - 2] ?? 0) + 1);
    const row = d[i]; if (row) row[j] = v;
  }
  return d[rows - 1]?.[cols - 1] ?? Math.max(a.length, b.length);
}

/** Typo tolerance: one slip in a word of 4–7 letters, two in a longer one. Short words must match exactly. */
export function typoMatch(typed: string, word: string): boolean {
  if (typed === word) return true;
  if (typed.length < 4 || Math.abs(typed.length - word.length) > 2) return false;
  return editDistance(typed, word) <= (typed.length >= 8 ? 2 : 1);
}

/** How well a name answers a query: whole match, starts with it, a word starts with it, contains it, then a near miss. 0 = no match. */
export function rankText(text: string, query: string): number {
  const t = fold(text).trim(), q = fold(query).trim();
  if (!q || !t) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  const words = searchWords(t), qWords = searchWords(q);
  if (qWords.length && qWords.every((w) => words.some((x) => x.startsWith(w)))) return 60;
  if (t.includes(q)) return 40;
  if (qWords.length && qWords.every((w) => words.some((x) => typoMatch(w, x)))) return 20;
  return 0;
}

export function rankBy<T>(items: T[], query: string, text: (item: T) => string, limit: number): T[] {
  return items.map((item, i) => ({ item, i, score: rankText(text(item), query) })).filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((r) => r.item);
}

export type CategorySuggestion = { value: string; label: string };
/** Marketplace departments that answer the query, typos included. */
export function categorySuggestions(query: string, limit = 3): CategorySuggestion[] {
  return rankBy(MARKET_DEPARTMENTS.map((d) => ({ value: d.value as string, label: d.label as string })), query, (d) => d.label, limit);
}

type ProductLike = { product_details?: unknown };
/** Brands found on the matching products themselves, so only brands that are really for sale are suggested. */
export function brandSuggestions(items: ProductLike[], query: string, limit = 3): string[] {
  const seen = new Map<string, string>();
  for (const it of items) {
    const brand = (it.product_details && typeof it.product_details === "object" ? (it.product_details as Record<string, unknown>)["brand"] : null);
    if (typeof brand === "string" && brand.trim() && !seen.has(fold(brand.trim()))) seen.set(fold(brand.trim()), brand.trim());
  }
  return rankBy([...seen.values()], query, (b) => b, limit);
}

/** The words people can actually find right now: department names plus the names and brands on current listings. */
export function buildVocabulary(items: (ProductLike & { title?: unknown; storefront_name?: unknown })[]): string[] {
  const words = new Set<string>();
  for (const d of MARKET_DEPARTMENTS) for (const w of searchWords(d.label)) if (w.length >= 4) words.add(w);
  for (const it of items) {
    const brand = it.product_details && typeof it.product_details === "object" ? (it.product_details as Record<string, unknown>)["brand"] : "";
    for (const text of [it.title, it.storefront_name, brand]) if (typeof text === "string") for (const w of searchWords(text)) if (w.length >= 4) words.add(w);
  }
  return [...words];
}

/**
 * Spelling correction: each typed word that is not a known word is replaced by the closest known one.
 * Returns null when nothing needs correcting or no confident correction exists — the query is never changed by a guess.
 */
export function correctQuery(query: string, vocabulary: readonly string[]): string | null {
  const known = new Set(vocabulary);
  let changed = false;
  const out = searchWords(query).map((w) => {
    if (known.has(w) || w.length < 4) return w;
    let best: string | null = null, bestD = 3;
    for (const v of vocabulary) {
      if (!typoMatch(w, v)) continue;
      const dist = editDistance(w, v);
      if (dist < bestD) { best = v; bestD = dist; }
    }
    if (best) { changed = true; return best; }
    return w;
  });
  return changed ? out.join(" ") : null;
}

/** The price a suggestion shows: the current or starting bid for an auction, otherwise the fixed price. Null when there is none. */
export function suggestionPrice(it: { is_auction?: unknown; current_bid?: unknown; starting_bid?: unknown; price?: unknown; buy_now_price?: unknown }): number | null {
  const pick = (...v: unknown[]) => { for (const x of v) { const n = Number(x); if (x != null && Number.isFinite(n) && n > 0) return n; } return null; };
  return it.is_auction ? pick(it.current_bid, it.starting_bid) : pick(it.price, it.buy_now_price);
}

/** Text safe to place inside a pattern filter: the characters that would change the filter's meaning are dropped. */
export const safePattern = (term: string) => term.replace(/[,()%*\\"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
