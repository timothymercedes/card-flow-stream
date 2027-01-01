import { describe, expect, it } from "vitest";
import { runHostedTick } from "@/lib/suppliers/cjHostedWorker.server";
import { cjQuotaPausedUntil, isCjProductGone, isCjQuotaError } from "@/lib/suppliers/cjQuotaPause";

const QUOTA = "Insufficient API points. Used today: 98620, Remaining: 0, Required: 50.";
type Call = { table: string; op: string; steps: [string, unknown[]][] };

/** Database stand-in: records every read and write and answers from a small script. */
function fakeDb(o: { backfillPending?: boolean; noLinks?: boolean; pageItems?: { ref: string; imageUrl: null }[] } = {}) {
  const coord: { last_error: string | null; last_run_at: string | null } = { last_error: null, last_run_at: null };
  const calls: Call[] = [], rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  let leaseHeld = false;
  const answer = (c: Call): { data: unknown; error: null } => {
    const has = (m: string) => c.steps.some(([n]) => n === m);
    const one = has("maybeSingle") || has("single");
    if (c.op !== "select") return { data: null, error: null };
    if (c.table === "bazaar_suppliers") return { data: { id: "sup-1" }, error: null };
    if (c.table === "bazaar_stores") return { data: { id: "store-1" }, error: null };
    if (c.table === "bazaar_scan_coordinator") return { data: { ...coord }, error: null };
    if (c.table === "bazaar_pricing_rules") return { data: { scope: "default", markup_percent: 15, min_profit_cents: 200 }, error: null };
    if (c.table === "bazaar_products") return { data: { id: "p-1", status: "draft", description: "", images: [], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" }, error: null };
    if (c.table === "bazaar_supplier_product_links") {
      if (o.noLinks) return { data: [], error: null };
      if (has("is")) { const skipped = c.steps.some(([n, a]) => n === "not" && String(a[2]).includes("p-1")); return { data: skipped ? [] : [{ product_id: "p-1" }], error: null }; }
      if (has("lt")) return { data: [], error: null };
      return { data: [{ id: "l-1", variant_id: "v-1", supplier_item_ref: "ref-1", supplier_sku: "sku-1", review_status: "pending", price_override_cents: null }], error: null };
    }
    if (c.table === "bazaar_backfill_queue") return { data: o.backfillPending ? (has("maybeSingle") ? { product_id: "p-1" } : { attempts: 0 }) : null, error: null };
    return { data: one ? null : [], error: null };
  };
  const from = (table: string) => {
    const c: Call = { table, op: "select", steps: [] };
    calls.push(c);
    const p: unknown = new Proxy({}, {
      get(_t, name: string) {
        if (name === "then") return (res: (v: unknown) => unknown) => Promise.resolve(answer(c)).then(res);
        return (...args: unknown[]) => { if (["update", "insert", "upsert", "delete"].includes(name)) c.op = name; c.steps.push([name, args]); return p; };
      },
    });
    return p;
  };
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    if (fn === "bazaar_acquire_scan_lease") { if (leaseHeld) return { data: [], error: null }; leaseHeld = true; return { data: [{ checkpoint: { cursor: { catIndex: 0, page: 1, offset: 0 }, totals: {}, categoriesTotal: 1, categories: [{ id: "c-1", name: "N", parent: "P", top: "T", topId: "t-1" }] } }], error: null }; }
    if (fn === "bazaar_save_scan_progress") { if (args["p_release"]) { leaseHeld = false; coord.last_error = (args["p_error"] as string | null) ?? null; coord.last_run_at = new Date(clock.now).toISOString(); } return { data: true, error: null }; }
    return { data: null, error: null };
  };
  const clock = { now: Date.parse("2026-12-05T00:00:00Z") };
  const writes = () => calls.filter((c) => c.op !== "select").map((c) => `${c.op}:${c.table}`);
  return { db: { from, rpc } as never, coord, calls, rpcs, writes, clock, leaseHeld: () => leaseHeld };
}
/** CJ stand-in that refuses everything while the allowance is used up. */
function fakeCj(state: { exhausted: boolean }) {
  const made: string[] = [];
  const call = <T,>(name: string, ok: T) => async () => { made.push(name); if (state.exhausted) throw new Error(QUOTA); return ok; };
  return {
    made,
    cj: {
      getCategories: call("getCategories", []),
      getProductDetail: call("getProductDetail", { ref: "ref-1", title: "x", description: "", images: [], variants: [] }),
      getInventoryByPid: call("getInventoryByPid", []),
      calculateShipping: call("calculateShipping", []),
      searchProducts: call("searchProducts", { items: [], total: 0 }),
    } as never,
  };
}
const realNow = Date.now;
async function tick(f: ReturnType<typeof fakeDb>, c: ReturnType<typeof fakeCj>) {
  Date.now = () => f.clock.now;
  try { return await runHostedTick(f.db, { budgetMs: 50_000, cj: c.cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
}

describe("catalog scan when CJ's daily request allowance is used up", () => {
  it("stops at the first refused request: one call, nothing recorded against any product, the reason saved, the lease returned", async () => {
    const state = { exhausted: true }, f = fakeDb({ backfillPending: true }), c = fakeCj(state);
    const r = await tick(f, c);
    expect(r).toMatchObject({ ran: true, quotaPaused: true, processed: 0, published: 0, hidden: 0, backfilled: 0 });
    expect(c.made).toEqual(["getProductDetail"]);
    expect(f.writes()).toEqual([]);
    expect(isCjQuotaError(f.coord.last_error)).toBe(true);
    expect(f.leaseHeld()).toBe(false);
    expect(f.calls.some((x) => x.table === "bazaar_backfill_queue")).toBe(false);
  });

  it("then answers at once for 15 minutes without a single CJ request or taking the lease", async () => {
    const state = { exhausted: true }, f = fakeDb(), c = fakeCj(state);
    await tick(f, c);
    const before = { cj: c.made.length, rpcs: f.rpcs.length, writes: f.writes().length };
    for (const minute of [1, 2, 5, 10, 14]) {
      f.clock.now = Date.parse("2026-12-05T00:00:00Z") + minute * 60_000;
      const r = await tick(f, c);
      expect(r).toMatchObject({ ran: false, retryAt: "2026-12-05T00:15:00.000Z" });
    }
    expect({ cj: c.made.length, rpcs: f.rpcs.length, writes: f.writes().length }).toEqual(before);
  });

  it("probes once after 15 minutes; still exhausted means one more call and another 15-minute pause", async () => {
    const state = { exhausted: true }, f = fakeDb(), c = fakeCj(state);
    await tick(f, c);
    f.clock.now += 15 * 60_000;
    const r = await tick(f, c);
    expect(r).toMatchObject({ ran: true, quotaPaused: true });
    expect(c.made).toHaveLength(2);
    f.clock.now += 60_000;
    expect(await tick(f, c)).toMatchObject({ ran: false, retryAt: "2026-12-05T00:30:00.000Z" });
    // Over a whole exhausted day: 96 probes instead of 1,440 slices of refused calls.
    expect(Math.ceil((24 * 60) / 15)).toBe(96);
  });

  it("resumes when requests are available again: the scan works, the pause is cleared, the next minute runs normally", async () => {
    const state = { exhausted: true }, f = fakeDb(), c = fakeCj(state);
    await tick(f, c);
    state.exhausted = false;
    f.clock.now += 15 * 60_000;
    const r = await tick(f, c);
    expect(r).toMatchObject({ ran: true, quotaPaused: false, error: null });
    expect(c.made).toEqual(expect.arrayContaining(["getProductDetail", "getInventoryByPid", "searchProducts"]));
    expect(f.coord.last_error).toBeNull();
    expect(cjQuotaPausedUntil({ lastError: f.coord.last_error, lastRunAt: f.coord.last_run_at, now: f.clock.now + 60_000 })).toBeNull();
    f.clock.now += 60_000;
    expect((await tick(f, c))["ran"]).toBe(true);
  });

  it("allowance runs out part-way through a product: the shipping quote refusal does not reject the option or hide the product", async () => {
    const f = fakeDb(), made: string[] = [];
    const cj = {
      getCategories: async () => [],
      getProductDetail: async () => { made.push("detail"); return { ref: "ref-1", title: "x", description: "", images: [], variants: [{ vid: "sku-1", costCents: 500, options: {}, name: "one" }] }; },
      getInventoryByPid: async () => { made.push("inventory"); return [{ vid: "sku-1", byCountry: { US: 9 } }]; },
      calculateShipping: async () => { made.push("shipping"); throw new Error(QUOTA); },
      searchProducts: async () => { made.push("search"); return { items: [], total: 0 }; },
    } as never;
    Date.now = () => f.clock.now;
    let r: Record<string, unknown>;
    try { r = await runHostedTick(f.db, { budgetMs: 50_000, cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
    expect(r).toMatchObject({ quotaPaused: true, hidden: 0, published: 0 });
    expect(made).toEqual(["detail", "inventory", "shipping"]);
    expect(f.writes()).toEqual([]);
  });

  it("a rate limit or CJ outage on the shipping quote is not a product failure either: nothing written, nothing hidden, no 15-minute pause", async () => {
    for (const err of [Object.assign(new Error("CJ unavailable (429)"), { code: "rate_limited", retryable: true }), Object.assign(new Error("CJ network error: reset"), { code: "upstream", retryable: true })]) {
      const f = fakeDb();
      const cj = {
        getCategories: async () => [],
        getProductDetail: async () => ({ ref: "ref-1", title: "x", description: "", images: [], variants: [{ vid: "sku-1", costCents: 500, options: {}, name: "one" }] }),
        getInventoryByPid: async () => [{ vid: "sku-1", byCountry: { US: 9 } }],
        calculateShipping: async () => { throw err; },
        searchProducts: async () => ({ items: [], total: 0 }),
      } as never;
      Date.now = () => f.clock.now;
      let r: Record<string, unknown>;
      try { r = await runHostedTick(f.db, { budgetMs: 50_000, cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
      expect(r).toMatchObject({ ran: true, quotaPaused: false, hidden: 0, published: 0 });
      expect(f.writes()).toEqual([]);
      expect(cjQuotaPausedUntil({ lastError: f.coord.last_error, lastRunAt: f.coord.last_run_at, now: f.clock.now + 60_000 })).toBeNull();
    }
  });

  it("a real answer still decides: an option CJ says has no shipping route is rejected as before", async () => {
    const f = fakeDb();
    const cj = {
      getCategories: async () => [],
      getProductDetail: async () => ({ ref: "ref-1", title: "x", description: "", images: [], variants: [{ vid: "sku-1", costCents: 500, options: {}, name: "one" }] }),
      getInventoryByPid: async () => [{ vid: "sku-1", byCountry: { US: 9 } }],
      calculateShipping: async () => [],
      searchProducts: async () => ({ items: [], total: 0 }),
    } as never;
    Date.now = () => f.clock.now;
    let r: Record<string, unknown>;
    try { r = await runHostedTick(f.db, { budgetMs: 50_000, cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
    expect(r).toMatchObject({ hidden: 1, quotaPaused: false });
    expect(f.writes()).toContain("update:bazaar_supplier_product_links");
  });

  it("a rate limit while reading a catalog product stops the walk at that product instead of recording it as an error and moving on", async () => {
    const f = fakeDb({ noLinks: true });
    const limited = Object.assign(new Error("CJ unavailable (429)"), { code: "rate_limited", retryable: true });
    const cj = {
      getCategories: async () => [],
      getProductDetail: async () => { throw limited; },
      getInventoryByPid: async () => { throw limited; },
      calculateShipping: async () => { throw limited; },
      searchProducts: async () => ({ items: [{ ref: "ref-9", imageUrl: "https://img.example/9.jpg" }], total: 1 }),
    } as never;
    Date.now = () => f.clock.now;
    let r: Record<string, unknown>;
    try { r = await runHostedTick(f.db, { budgetMs: 50_000, cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
    expect(r).toMatchObject({ ran: true, processed: 0, quotaPaused: false });
    expect(f.writes().filter((w) => w.includes("bazaar_scan_outcomes"))).toEqual([]);
    const last = f.rpcs.filter((x) => x.fn === "bazaar_save_scan_progress").at(-1)!;
    expect((last.args["p_checkpoint"] as { cursor: { offset: number } }).cursor.offset).toBe(0);
    expect(f.leaseHeld()).toBe(false);
  });

  it("CJ's definite 'removed from shelves' answer retires the product's options once instead of being asked again every minute", async () => {
    const f = fakeDb(); let detail = 0;
    const cj = {
      getCategories: async () => [],
      getProductDetail: async () => { detail++; throw new Error("Product has been removed from shelves, pid:2098317266832097281"); },
      getInventoryByPid: async () => [],
      calculateShipping: async () => [],
      searchProducts: async () => ({ items: [], total: 0 }),
    } as never;
    Date.now = () => f.clock.now;
    let r: Record<string, unknown>;
    try { r = await runHostedTick(f.db, { budgetMs: 50_000, cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
    expect(r).toMatchObject({ hidden: 1, error: null, quotaPaused: false });
    expect(detail).toBe(1);
    const link = f.calls.find((c) => c.op === "update" && c.table === "bazaar_supplier_product_links")!;
    expect(link.steps[0]![1][0]).toMatchObject({ review_status: "rejected", sync_status: "discontinued" });
    expect(isCjProductGone(new Error(QUOTA))).toBe(false);
    expect(isCjProductGone(Object.assign(new Error("CJ unavailable (502)"), { retryable: true }))).toBe(false);
  });

  it("a different error does not pause the scan, and a clock problem can never pause it forever", () => {
    const now = Date.parse("2026-12-05T00:00:00Z");
    expect(cjQuotaPausedUntil({ lastError: "qualify: CJ unavailable (502)", lastRunAt: "2026-12-04T23:59:00Z", now })).toBeNull();
    expect(cjQuotaPausedUntil({ lastError: `qualify: ${QUOTA}`, lastRunAt: "2026-12-04T23:59:00Z", now })).toBe(Date.parse("2026-12-05T00:14:00Z"));
    expect(cjQuotaPausedUntil({ lastError: QUOTA, lastRunAt: "2027-01-01T00:00:00Z", now })).toBeNull();
  });
});

describe("catalog scan with the real client's method shape (Jan 1 2027: the scan failed every other minute)", () => {
  /** Like the real client: its methods need the client itself, so a detached copy throws exactly as it did live. */
  function clientLike(f: ReturnType<typeof fakeDb>) {
    const inner = f.db as unknown as { from: (t: string) => unknown; rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown> };
    return {
      rest: {},
      from(this: { rest?: unknown } | undefined, table: string) { if (!this?.rest) throw new TypeError("Cannot read properties of undefined (reading 'rest')"); return inner.from(table); },
      rpc(this: { rest?: unknown } | undefined, fn: string, args: Record<string, unknown>) { if (!this?.rest) throw new TypeError("Cannot read properties of undefined (reading 'rest')"); return inner.rpc(fn, args); },
    } as never;
  }
  const run = async (f: ReturnType<typeof fakeDb>, db: never, c: ReturnType<typeof fakeCj>) => {
    Date.now = () => f.clock.now;
    try { return await runHostedTick(db, { budgetMs: 50_000, cj: c.cj }) as Record<string, unknown>; } finally { Date.now = realNow; }
  };

  it("asks which products are popular without throwing, finishes the run and gives the lease back", async () => {
    const f = fakeDb({ noLinks: true }), c = fakeCj({ exhausted: false });
    const r = await run(f, clientLike(f), c);
    expect(r).toMatchObject({ ran: true, error: null });
    expect(f.rpcs.some((x) => x.fn === "bazaar_popular_product_ids")).toBe(true);
    expect(f.leaseHeld()).toBe(false);
    // The next minute runs again instead of finding the lease still held.
    f.clock.now += 60_000;
    expect(await run(f, clientLike(f), c)).toMatchObject({ ran: true });
  });

  it("a fault while choosing the next product is recorded and the lease is still returned", async () => {
    const f = fakeDb({ noLinks: true }), c = fakeCj({ exhausted: false });
    const db = clientLike(f) as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown> };
    const rpc = db.rpc;
    db.rpc = function (this: unknown, fn: string, args: Record<string, unknown>) { if (fn === "bazaar_popular_product_ids") return Promise.resolve({ data: null, error: { code: "XX000", message: "popular list unreadable" } }); return rpc.call(this, fn, args); };
    const r = await run(f, db as never, c);
    expect(r).toMatchObject({ ran: true });
    expect(String(r["error"])).toContain("popular list unreadable");
    expect(f.leaseHeld()).toBe(false);
    expect(f.writes()).toEqual([]);
  });
});
