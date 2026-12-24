/**
 * Gathers requests made within a few milliseconds of each other into one call. Each caller still gets its own answer
 * (or its own failure). Requests are grouped by `scope` (the signed-in member), so two members never share a call.
 */
export function createRequestBatch<Item, Result>(options: { key: (item: Item) => string; wait?: number; max?: number }) {
  type Waiter = { resolve: (r: Result) => void; reject: (e: unknown) => void };
  type Group = { send: (items: Item[]) => Promise<Result[]>; items: Map<string, { item: Item; waiters: Waiter[] }>; timer: ReturnType<typeof setTimeout> | null };
  const groups = new Map<string, Group>();
  const wait = options.wait ?? 20, max = options.max ?? 20;
  const flush = (scope: string) => {
    const group = groups.get(scope);
    if (!group) return;
    groups.delete(scope);
    if (group.timer) clearTimeout(group.timer);
    const entries = [...group.items.values()];
    for (let i = 0; i < entries.length; i += max) {
      const part = entries.slice(i, i + max);
      group.send(part.map(e => e.item)).then(results => {
        part.forEach((e, n) => {
          const result = results[n];
          for (const w of e.waiters) { if (result === undefined) w.reject(new Error("No answer.")); else w.resolve(result); }
        });
      }, error => { for (const e of part) for (const w of e.waiters) w.reject(error); });
    }
  };
  return function load(scope: string, item: Item, send: (items: Item[]) => Promise<Result[]>): Promise<Result> {
    return new Promise<Result>((resolve, reject) => {
      let group = groups.get(scope);
      if (!group) { group = { send, items: new Map(), timer: null }; groups.set(scope, group); group.timer = setTimeout(() => flush(scope), wait); }
      const id = options.key(item);
      const entry = group.items.get(id) ?? { item, waiters: [] };
      entry.waiters.push({ resolve, reject });
      group.items.set(id, entry);
      if (group.items.size >= max) flush(scope);
    });
  };
}
