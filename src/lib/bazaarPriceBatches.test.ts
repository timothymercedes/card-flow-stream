import { beforeEach, describe, expect, it, vi } from "vitest";

// 5 price-ordered batches of 96 options; only products in the 4th batch belong to the chosen department.
const db = vi.hoisted(() => ({ ranges: [] as number[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(table: string) {
      let start = 0, ids: string[] = [], dept: string | null = null;
      const q = {
        select() { return q; }, order() { return q; }, gt() { return q; }, gte() { return q; }, lte() { return q; }, or() { return q; },
        eq(column: string, value: string) { if (column === "department") dept = value; return q; },
        in(_column: string, value: string[]) { ids = value; return q; },
        range(from: number) { start = from; db.ranges.push(from); return q; },
        then(resolve: (value: unknown) => unknown) {
          if (table === "bazaar_product_variants") {
            const batch = start / 96;
            // A select without a range is the variants read for the products found.
            const rows = batch < 5 ? Array.from({ length: batch === 4 ? 10 : 96 }, (_, i) => ({ product_id: `b${batch}-${i}`, price_cents: 100 + batch })) : [];
            return Promise.resolve({ data: ids.length ? [] : rows, error: null }).then(resolve);
          }
          const rows = ids.map((id) => ({ id, department: id.startsWith("b3-") ? "Footwear" : "Fashion" })).filter((r) => !dept || r.department === dept);
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return q;
    },
  },
}));

import { fetchBazaarProducts } from "./bazaar";

describe("PB Bazaar price and stock filters inside a department", () => {
  beforeEach(() => { db.ranges.length = 0; });
  it("keeps reading price batches until the department's items are found, and says where to continue", async () => {
    const page = await fetchBazaarProducts("Footwear", 0, { sort: "price_asc" });
    expect(page.items).toHaveLength(96);
    expect(page.items[0]?.id).toBe("b3-0");
    expect(db.ranges).toEqual([0, 96, 192, 288]);
    expect(page).toMatchObject({ more: true, next: 4 });
    const last = await fetchBazaarProducts("Footwear", page.next, { sort: "price_asc" });
    expect(last).toMatchObject({ items: [], more: false, next: 5 });
  });
  it("reads a single batch when nothing narrows it and stops after a bounded number when nothing matches", async () => {
    expect(await fetchBazaarProducts(undefined, 0, { sort: "price_asc" })).toMatchObject({ more: true, next: 1 });
    db.ranges.length = 0;
    const none = await fetchBazaarProducts("Tools", 0, { inStock: true });
    expect(none.items).toHaveLength(0);
    expect(db.ranges).toEqual([0, 96, 192, 288, 384]);
    expect(none.more).toBe(false);
  });
});
