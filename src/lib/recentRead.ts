// A short memory of reads the page frame repeats on every page change (cart count, account hold, staff alert
// counts, saved preferences, the member's own picture). Every page draws its own frame, so without this each
// page change asked the same questions again within a second. Entries are per browser tab, never shared between
// accounts (callers put the member's id in the key), and anything that changes the answer forgets it.
type Entry = { at: number; value: Promise<unknown> };
const store = new Map<string, Entry>();

/** The answer read less than ttlMs ago under this key, or a fresh read. A failed read is never remembered. */
export function recentRead<T>(key: string, ttlMs: number, read: () => PromiseLike<T>, now: number = Date.now()): Promise<T> {
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = Promise.resolve().then(read);
  const entry: Entry = { at: now, value };
  store.set(key, entry);
  value.catch(() => { if (store.get(key) === entry) store.delete(key); });
  if (store.size > 300) for (const [k, e] of store) if (now - e.at > 120_000) store.delete(k);
  return value;
}
/** Forget every remembered answer whose key starts with the prefix (after a change, or a live update). */
export function forgetRecent(prefix: string) {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
}
