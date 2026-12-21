import { describe, expect, it } from "vitest";
import { popularProductIds, qualifyTurn } from "@/lib/suppliers/cjQualify";
import { runHostedTick } from "@/lib/suppliers/cjHostedWorker.server";

/** Database stand-in holding listed products with an old check and never-checked drafts. */
function fakeDb(listed: string[], drafts: string[], popular: string[] = [], popularityInstalled = true) {
  const picked: string[] = [], writes: string[] = [];
  const answer = (table: string, op: string, steps: [string, unknown[]][]) => {
    const has = (m: string) => steps.some(([n]) => n === m);
    if (op !== "select") { writes.push(`${op}:${table}`); return { data: null, error: null }; }
    if (table === "bazaar_suppliers") return { data: { id: "sup-1" }, error: null };
    if (table === "bazaar_stores") return { data: { id: "store-1" }, error: null };
    if (table === "bazaar_scan_coordinator") return { data: { last_error: null, last_run_at: null }, error: null };
    if (table === "bazaar_order_items") return { data: popular.map((id) => ({ product_id: id, quantity: 1 })), error: null };
    if (table === "bazaar_pricing_rules") return { data: { scope: "default", markup_percent: 15, min_profit_cents: 200 }, error: null };
    if (table === "bazaar_supplier_product_links" && has("not")) {
      const skip = String(steps.find(([n]) => n === "not")![1][2]);
      const only = steps.find(([n]) => n === "in")?.[1][1] as string[] | undefined;
      const pool = (has("lt") ? listed : has("is") ? drafts : []).filter((x) => !only || only.includes(x));
      const id = pool.find((x) => !skip.includes(x));
      if (id) picked.push(id);
      return { data: id ? [{ product_id: id }] : [], error: null };
    }
    return { data: has("maybeSingle") || has("single") ? null : [], error: null };
  };
  const from = (table: string) => {
    const c = { op: "select", steps: [] as [string, unknown[]][] };
    const p: unknown = new Proxy({}, { get(_t, name: string) {
      if (name === "then") return (res: (v: unknown) => unknown) => Promise.resolve(answer(table, c.op, c.steps)).then(res);
      return (...args: unknown[]) => { if (["update", "insert", "upsert", "delete"].includes(name)) c.op = name; c.steps.push([name, args]); return p; };
    } });
    return p;
  };
  let lease = false;
  const rpc = async (fn: string) => {
    if (fn === "bazaar_acquire_scan_lease") { if (lease) return { data: [], error: null }; lease = true; return { data: [{ checkpoint: { cursor: { catIndex: 0, page: 1, offset: 0, done: true }, totals: {}, categoriesTotal: 1, categories: [{ id: "c-1", name: "N", parent: "P", top: "T", topId: "t-1" }] } }], error: null }; }
    if (fn === "bazaar_popular_product_ids") return popularityInstalled
      ? { data: popular.map((product_id) => ({ product_id })), error: null }
      : { data: null, error: { code: "PGRST202", message: "Not installed" } };
    return { data: true, error: null };
  };
  return { db: { from, rpc } as never, picked, writes };
}
const cj = { getCategories: async () => [], getProductDetail: async () => ({ ref: "r", title: "x", description: "", images: [], variants: [] }), getInventoryByPid: async () => [], calculateShipping: async () => [], searchProducts: async () => ({ items: [], total: 0 }) } as never;
// A picked product is only checked once per run; the first read of each pick decides the order.
const order = (picked: string[]) => picked.filter((x, i) => picked.indexOf(x) === i);

describe("catalog scan shares CJ's limited daily allowance between listed products and new drafts", () => {
  it("gives listed products three turns for every new-product turn", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(qualifyTurn)).toEqual(["published", "published", "published", "draft", "published", "published", "published", "draft"]);
  });
  it("a growing pile of new drafts no longer starves listed products: three listed products go first", async () => {
    const f = fakeDb(["listed-1", "listed-2", "listed-3", "listed-4"], ["draft-1", "draft-2", "draft-3"]);
    await runHostedTick(f.db, { budgetMs: 50_000, cj });
    expect(order(f.picked)).toEqual(["listed-1", "listed-2", "listed-3", "draft-1", "listed-4", "draft-2", "draft-3"]);
  });
  it("with no stale listed product every turn goes to drafts, and the other way round", async () => {
    const a = fakeDb([], ["draft-1", "draft-2"]); await runHostedTick(a.db, { budgetMs: 50_000, cj });
    expect(order(a.picked)).toEqual(["draft-1", "draft-2"]);
    const b = fakeDb(["listed-1", "listed-2"], []); await runHostedTick(b.db, { budgetMs: 50_000, cj });
    expect(order(b.picked)).toEqual(["listed-1", "listed-2"]);
  });
  it("the ordering removes nothing: no product or option row is deleted", async () => {
    const f = fakeDb(["listed-1"], ["draft-1"]); await runHostedTick(f.db, { budgetMs: 50_000, cj });
    expect(f.writes.filter((w) => w.startsWith("delete:"))).toEqual([]);
  });
  it("popular products are re-checked first, then the rest of the catalog rotates oldest first", async () => {
    const f = fakeDb(["old-1", "old-2", "hot-1"], [], ["hot-1"]); await runHostedTick(f.db, { budgetMs: 50_000, cj });
    expect(order(f.picked)).toEqual(["hot-1", "old-1", "old-2"]);
  });
  it("keeps order-only popularity when the view-count database step is not installed", async () => {
    const f = fakeDb(["old-1", "hot-1"], [], ["hot-1"], false);
    await runHostedTick(f.db, { budgetMs: 50_000, cj });
    expect(order(f.picked)).toEqual(["hot-1", "old-1"]);
  });
  it("popularity ranks by units ordered and is capped so it cannot take over the rotation", () => {
    const rows = [{ product_id: "a", quantity: 1 }, { product_id: "b", quantity: 3 }, { product_id: "a", quantity: 1 }, { product_id: null, quantity: 9 }, { product_id: "c", quantity: 1 }];
    expect(popularProductIds(rows, 2)).toEqual(["b", "a"]);
  });
});
