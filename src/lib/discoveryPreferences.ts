/** Private recommendation choices. They narrow discovery only, never authorize content or hide intentional searches. */
import { searchMatches } from './searchTerm';
export type DiscoveryPreferences = { enabled: boolean; learning: boolean; exclusions: string[]; resetAt: number; hidden: string[];
  /** Set only by the search results page (never saved): sections keep just the entries that fit these words. */
  search?: string };
/** The most posts a member can keep hidden; hiding one more drops the oldest. */
export const MAX_HIDDEN_POSTS = 300;
export const DEFAULT_DISCOVERY: DiscoveryPreferences = { enabled: true, learning: true, exclusions: [], resetAt: 0, hidden: [] };
const normalizeText = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/^#/, '').replace(/[_-]+/g, ' ').trim();
export function normalizeDiscovery(value: unknown): DiscoveryPreferences {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const exclusions = [...new Set((Array.isArray(v['exclusions']) ? v['exclusions'] : []).filter((x): x is string => typeof x === 'string').map(x => normalizeText(x).slice(0, 100)).filter(Boolean))].slice(0, 100);
  const hidden = [...new Set((Array.isArray(v['hidden']) ? v['hidden'] : []).filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))].slice(0, MAX_HIDDEN_POSTS);
  return { enabled: v['enabled'] !== false, learning: v['learning'] !== false, exclusions, resetAt: typeof v['resetAt'] === 'number' && Number.isFinite(v['resetAt']) ? Math.max(0, v['resetAt']) : 0, hidden };
}
/** Whole words/phrases, not substrings: excluding art does not exclude a cart. */
export function matchesDiscoveryTerm(text: string, term: string): boolean {
  const normalized = normalizeText(text).replace(/[^\p{L}\p{N}]+/gu, ' ');
  const needle = normalizeText(term).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return !!needle && ` ${normalized} `.includes(` ${needle} `);
}
export function discoveryAllowed(preferences: DiscoveryPreferences, text: string, topics: readonly (string | null | undefined)[] = [], intentional = false): boolean {
  if (preferences.search) return searchMatches(preferences.search, [text], topics);
  return intentional || !preferences.exclusions.some(term => [text, ...topics.filter((x): x is string => typeof x === 'string')].some(value => matchesDiscoveryTerm(value, term)));
}
export function learnedDiscoveryTerms(preferences: DiscoveryPreferences, viewed: readonly { title: string; at: number }[]): string[] {
  if (!preferences.enabled || !preferences.learning) return [];
  const counts = new Map<string, number>();
  for (const entry of viewed) {
    if (entry.at <= preferences.resetAt) continue;
    for (const word of new Set(normalizeText(entry.title).match(/[\p{L}\p{N}]{4,}/gu) ?? [])) {
      if (['with', 'from', 'this', 'that', 'your', 'item', 'store'].includes(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20).map(([term]) => term);
}
/** "Hide this post": a private choice that only removes the post from this member's own feed. */
export const isHiddenPost = (preferences: DiscoveryPreferences, postId: string): boolean => preferences.hidden.includes(postId);
export const hidePost = (preferences: DiscoveryPreferences, postId: string): DiscoveryPreferences =>
  normalizeDiscovery({ ...preferences, hidden: [postId, ...preferences.hidden.filter(id => id !== postId)] });
export const unhidePost = (preferences: DiscoveryPreferences, postId: string): DiscoveryPreferences =>
  normalizeDiscovery({ ...preferences, hidden: preferences.hidden.filter(id => id !== postId) });

