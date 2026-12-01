import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ calls: [] as { table: string; method: string; args: unknown[] }[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(table: string) {
      const filters: { column: string; value: unknown }[] = [];
      let term = "";
      let start = 0;
      let end = 23;
      const query = {
        select(value: string) { db.calls.push({ table, method: "select", args: [value] }); return query; },
        eq(column: string, value: unknown) { filters.push({ column, value }); db.calls.push({ table, method: "eq", args: [column, value] }); return query; },
        or(value: string, options?: unknown) { term = value.split('"%')[1]?.split('%"')[0]?.toLowerCase() ?? ""; db.calls.push({ table, method: "or", args: [value, options] }); return query; },
        order() { return query; },
        in() { return query; },
        gt(column: string, value: unknown) { db.calls.push({ table, method: "gt", args: [column, value] }); return query; },
        range(from: number, to: number) { start = from; end = to; db.calls.push({ table, method: "range", args: [from, to] }); return query; },
        then(resolve: (value: unknown) => unknown) {
          if (table === "bazaar_product_variants") return Promise.resolve({ data: [{ product_id: "30", price_cents: 2000 }], error: null }).then(resolve);
          const rows = Array.from({ length: 55 }, (_, i) => ({ id: String(i), title: i < 30 ? "New coat" : "Older pocket jacket", brand: "Apex", department: "Fashion", status: i === 54 ? "draft" : "published" }));
          const matching = rows.filter((row) => filters.every(({ column, value }) => row[column as keyof typeof row] === value) && (!term || [row.title, row.brand, row.department].some((value) => value.toLowerCase().includes(term))));
          return Promise.resolve({ data: matching.slice(start, end + 1), error: null }).then(resolve);
        },
      };
      return query;
    },
  },
}));

import { bazaarSearchFilter, fetchBazaarProducts } from "./bazaar";

describe("Bazaar catalog search", () => {
  beforeEach(() => { db.calls.length = 0; });

  it("finds published products older than the first 24 without loading newer pages", async () => {
    const initial = await fetchBazaarProducts(undefined, 0, {});
    expect(initial.items.map((p) => p.id)).not.toContain("30");
    const result = await fetchBazaarProducts(undefined, 0, { search: "pocket jacket" });
    expect(result.items[0]?.id).toBe("30");
    expect(result.items).toHaveLength(24);
    expect(result.items.map((p) => p.id)).not.toContain("54");
    expect(result.more).toBe(true);
    const second = await fetchBazaarProducts(undefined, 1, { search: "pocket jacket" });
    expect(second.items).toHaveLength(0);
    expect(second.more).toBe(false);
  });

  it("searches brand and department while preserving the selected department", async () => {
    expect((await fetchBazaarProducts("Fashion", 0, { search: "Apex" })).items).toHaveLength(24);
    expect((await fetchBazaarProducts(undefined, 0, { search: "Fashion" })).items).toHaveLength(24);
    expect((await fetchBazaarProducts("Tools", 0, { search: "Apex" })).items).toHaveLength(0);
  });

  it("searches price/stock pages using bounded separate reads rather than timeout-prone joins", async () => {
    await fetchBazaarProducts("Fashion", 0, { search: "jacket", sort: "price_asc", inStock: true });
    const calls = db.calls.filter((call) => call.table === "bazaar_product_variants");
    expect(calls.find((call) => call.method === "select")?.args).toEqual(["product_id, price_cents"]);
    expect(calls.find((call) => call.method === "range")?.args).toEqual([0, 95]);
    expect(calls.find((call) => call.method === "gt")?.args).toEqual(["quantity", 0]);
    const productCalls = db.calls.filter((call) => call.table === "bazaar_products");
    expect(productCalls.find((call) => call.method === "or")?.args[0]).toBe(bazaarSearchFilter("jacket"));
    expect(productCalls.filter((call) => call.method === "eq").map((call) => call.args)).toContainEqual(["status", "published"]);
    expect(productCalls.filter((call) => call.method === "eq").map((call) => call.args)).toContainEqual(["department", "Fashion"]);
  });

  it("keeps punctuation from becoming query operators", () => {
    expect(bazaarSearchFilter("%,()*_\"\\")).toBeNull();
    expect(bazaarSearchFilter("A.B")).toBe('title.ilike."%A.B%",brand.ilike."%A.B%",department.ilike."%A.B%"');
  });
});