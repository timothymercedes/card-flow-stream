// Several parts of one page often ask for the same thing at the same moment (the member's roles,
// level, inbox). This hands them all the one request already on its way, and its answer for a few
// seconds after. Keys always carry the member's id, and everything is forgotten when the account
// changes. It only shares requests the member was already allowed to make; it grants nothing.
type Entry = { at: number; value: Promise<unknown> };
const entries = new Map<string, Entry>();

export function sharedRead<T>(key: string, ttlMs: number, load: () => PromiseLike<T>): Promise<T> {
  if (typeof window === "undefined") return Promise.resolve(load());
  const now = Date.now(), hit = entries.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = Promise.resolve(load()).then((result) => {
    // A refused or failed read is never remembered.
    if ((result as { error?: unknown } | null)?.error && entries.get(key)?.value === value) entries.delete(key);
    return result;
  }, (e) => { if (entries.get(key)?.value === value) entries.delete(key); throw e; });
  entries.set(key, { at: now, value });
  return value;
}
export function forgetSharedReads(prefix?: string) {
  if (!prefix) { entries.clear(); return; }
  for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
}
