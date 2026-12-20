// What a page showed the last time it was open in this browser tab, so coming back to it shows that content at once
// while the page reads the current content again in the background. Nothing here decides what anyone may see: a
// page only remembers what the server already gave this viewer, the fresh read always replaces it, and a member's
// entries are dropped the moment a different account (or no account) is seen. Kept in memory only: closing or
// reloading the tab forgets everything. Never used on the server.
type Entry = { at: number; value: unknown };
const store = new Map<string, Entry>();
let member: string | null = null;
/** Content older than this is not shown again; the page loads normally instead. */
export const PAGE_MEMORY_MS = 10 * 60_000;
const MAX_ENTRIES = 40;
/** For content every visitor receives identically (for example the list of public live shows). */
export const PUBLIC_PAGE = "public";

function scopeKey(scope: string | null | undefined, key: string): string | null {
  if (typeof window === "undefined") return null;
  if (scope === PUBLIC_PAGE) return `public|${key}`;
  const viewer = scope ?? null;
  if (viewer !== member) {
    // Another account, or signing out: nothing a member was shown stays behind.
    for (const k of [...store.keys()]) if (!k.startsWith("public|")) store.delete(k);
    member = viewer;
  }
  return viewer ? `m:${viewer}|${key}` : null;
}
/** What this viewer was last shown under this key, or null. */
export function recallPage<T>(scope: string | null | undefined, key: string, maxAgeMs: number = PAGE_MEMORY_MS, now: number = Date.now()): T | null {
  const k = scopeKey(scope, key);
  const hit = k ? store.get(k) : undefined;
  if (!k || !hit) return null;
  // Fast-changing content passes a shorter age, so it is shown again only while it is still likely to be right.
  if (now - hit.at > Math.min(maxAgeMs, PAGE_MEMORY_MS)) { if (now - hit.at > PAGE_MEMORY_MS) store.delete(k); return null; }
  return hit.value as T;
}
/** Remember what the page now shows. Signed-out visitors' personal pages are never remembered. */
export function rememberPage(scope: string | null | undefined, key: string, value: unknown, now: number = Date.now()) {
  const k = scopeKey(scope, key);
  if (!k) return;
  store.delete(k); store.set(k, { at: now, value });
  while (store.size > MAX_ENTRIES) { const oldest = store.keys().next().value; if (oldest === undefined) break; store.delete(oldest); }
}
/** Forget remembered pages: all of them, or those whose key starts with the prefix (after a change that affects them). */
export function forgetPages(prefix?: string) {
  for (const k of [...store.keys()]) if (!prefix || k.slice(k.indexOf("|") + 1).startsWith(prefix)) store.delete(k);
}
