/**
 * Small in-memory stand-in for the database client, for tests only. Rows live in plain arrays, filters
 * are really applied and writes really change the rows, so a test can follow one record through several
 * steps. `expand` attaches the joined rows a query asks for (e.g. a link's product) before filtering.
 */
type Row = Record<string, any>;
type Filter = (r: Row) => boolean;
export type MemoryDb = ReturnType<typeof memoryDb>;

export function memoryDb(tables: Record<string, Row[]>, o: { expand?: Record<string, (row: Row, t: Record<string, Row[]>) => Row>; rpc?: (fn: string, args: Row) => unknown } = {}) {
  const writes: { table: string; op: string; rows: number }[] = [];
  let seq = 0;
  const read = (path: string, r: Row) => path.split(".").reduce<any>((v, k) => (v == null ? v : v[k]), r);
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Filter[] = [];
    let op = "select", payload: any = null, single = false, limit = Infinity, order: { col: string; asc: boolean } | null = null, returning = false;
    const full = (r: Row) => (o.expand?.[table] ? o.expand[table]!(r, tables) : r);
    const run = () => {
      if (op === "insert" || op === "upsert") {
        const list: Row[] = (Array.isArray(payload) ? payload : [payload]).map((x: Row) => ({ id: x["id"] ?? `${table}-${++seq}`, ...x }));
        rows.push(...list); writes.push({ table, op, rows: list.length });
        return { data: single ? list[0] ?? null : returning ? list : null, error: null };
      }
      const hit = rows.filter((r) => filters.every((f) => f(full(r))));
      if (op === "update") { for (const r of hit) Object.assign(r, payload); writes.push({ table, op, rows: hit.length }); return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null }; }
      if (op === "delete") { for (const r of hit) rows.splice(rows.indexOf(r), 1); writes.push({ table, op, rows: hit.length }); return { data: null, error: null }; }
      let out = hit.map((r) => ({ ...full(r) }));
      if (order) { const { col, asc } = order; out.sort((a, b) => (String(read(col, a) ?? "") < String(read(col, b) ?? "") ? -1 : 1) * (asc ? 1 : -1)); }
      out = out.slice(0, limit);
      return { data: single ? out[0] ?? null : out, error: null };
    };
    const q: any = {
      select: () => { if (op !== "select") returning = true; return q; },
      insert: (v: any) => { op = "insert"; payload = v; return q; },
      upsert: (v: any) => { op = "upsert"; payload = v; return q; },
      update: (v: any) => { op = "update"; payload = v; return q; },
      delete: () => { op = "delete"; return q; },
      eq: (c: string, v: unknown) => { filters.push((r) => read(c, r) === v); return q; },
      neq: (c: string, v: unknown) => { filters.push((r) => read(c, r) !== v); return q; },
      in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(read(c, r))); return q; },
      is: (c: string, v: unknown) => { filters.push((r) => (read(c, r) ?? null) === v); return q; },
      lt: (c: string, v: string) => { filters.push((r) => read(c, r) != null && String(read(c, r)) < v); return q; },
      not: (c: string, _op: string, v: string) => { const list = v.replace(/[()]/g, "").split(","); filters.push((r) => !list.includes(String(read(c, r)))); return q; },
      order: (c: string, a?: { ascending?: boolean }) => { order = { col: c, asc: a?.ascending !== false }; return q; },
      limit: (n: number) => { limit = n; return q; },
      maybeSingle: () => { single = true; return q; },
      single: () => { single = true; return q; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return q;
  };
  const rpc = async (fn: string, args: Row) => ({ data: o.rpc ? o.rpc(fn, args) : null, error: null });
  return { from, rpc, tables, writes, snapshot: (t: string) => JSON.stringify(tables[t] ?? []) };
}
