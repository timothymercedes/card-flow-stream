// The database search step (release-candidates/bazaar-search-index) is used when installed and skipped when not.
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rpc: [] as { name: string; args: Record<string, unknown> }[], or: 0, installed: true, ids: ["b", "a"], failure: null as null | { code: string } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc(name: string, args: Record<string, unknown>) {
      db.rpc.push({ name, args });
      if (db.failure) return Promise.resolve({ data: null, error: db.failure });
      return Promise.resolve(db.installed ? { data: db.ids, error: null } : { data: null, error: { code: "PGRST202" } });
    },
    from(table: string) {
      const query = {
        select() { return query; }, eq() { return query; }, order() { return query; }, range() { return query; }, limit() { return query; }, in() { return query; },
        or() { db.or += 1; return query; },
        then(resolve: (value: unknown) => unknown) {
          if (table === "bazaar_product_variants") return Promise.resolve({ data: [], error: null }).then(resolve);
          return Promise.resolve({ data: [{ id: "a" }, { id: "b" }, { id: "c" }].filter((r) => db.or > 0 || db.ids.includes(r.id)), error: null }).then(resolve);
        },
      };
      return query;
    },
  },
}));

import { fetchNewProducts, resetBazaarSearchStep, searchBazaarProducts } from "./bazaar";

describe("Bazaar search step", () => {
  beforeEach(() => { db.rpc.length = 0; db.or = 0; db.installed = true; db.ids = ["b", "a"]; db.failure = null; resetBazaarSearchStep(); });

  it("asks the database step for the page and keeps the order it returned", async () => {
    const items = await fetchNewProducts("Fashion", 2, "pocket (jacket)");
    expect(db.rpc).toEqual([{ name: "bazaar_search_product_ids", args: { _term: "pocket  jacket", _department: "Fashion", _limit: 24, _offset: 48 } }]);
    expect(items.map((p) => p.id)).toEqual(["b", "a"]);
    expect(db.or).toBe(0);
  });

  it("returns nothing when the step finds nothing, without searching a second way", async () => {
    db.ids = [];
    expect(await searchBazaarProducts("nothing", 12)).toEqual([]);
    expect(db.or).toBe(0);
  });

  it("searches the earlier way when the step is not installed, and asks only once per tab", async () => {
    db.installed = false;
    expect((await searchBazaarProducts("coat", 12)).map((p) => p.id)).toEqual(["a", "b", "c"]);
    await searchBazaarProducts("coat", 12);
    expect(db.rpc).toHaveLength(1);
    expect(db.or).toBe(2);
  });

  it("never asks the step when there is no search text", async () => {
    await fetchNewProducts(undefined, 0, "");
    expect(db.rpc).toHaveLength(0);
  });

  it("reports a real failure instead of hiding it behind the earlier search", async () => {
    db.failure = { code: "57014" };
    await expect(searchBazaarProducts("coat", 12)).rejects.toEqual({ code: "57014" });
  });
});
