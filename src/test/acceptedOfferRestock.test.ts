import { describe, expect, it } from "vitest";
import { offerSaleLeavesStock } from "@/lib/acceptedOfferOrder";
import { reopenListingsAfterOfferSale } from "@/lib/acceptedOfferRestock.server";

const held = { closed_at: "2026-12-31T18:00:00Z", closed_by: "offer", closed_winner_id: "buyer", is_auction: false, quantity: 3, sold_count: 2 };
describe("a multi-quantity listing after a paid accepted offer", () => {
  it("goes back on sale when units remain", () => { expect(offerSaleLeavesStock(held, "buyer")).toBe(true); });
  it("stays closed when the last unit was sold, for a single item, an auction, another buyer or another kind of sale", () => {
    expect(offerSaleLeavesStock({ ...held, sold_count: 3 }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock({ ...held, quantity: 1, sold_count: 1 }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock({ ...held, quantity: null, sold_count: 0 }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock({ ...held, is_auction: true }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock(held, "someone-else")).toBe(false);
    expect(offerSaleLeavesStock({ ...held, closed_by: "trade" }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock({ ...held, closed_at: null }, "buyer")).toBe(false);
    expect(offerSaleLeavesStock(null, "buyer")).toBe(false);
  });
  it("is not reopened before the sold unit is counted", () => { expect(offerSaleLeavesStock({ ...held, sold_count: 0 }, "buyer")).toBe(false); });

  function db(listing: Record<string, unknown>, orders: Record<string, unknown>[]) {
    const updates: { patch: Record<string, unknown>; filters: [string, unknown][] }[] = [];
    const from = (table: string) => {
      const filters: [string, unknown][] = []; let patch: Record<string, unknown> | null = null;
      const q: any = {
        select: () => q, in: () => q, eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
        update: (p: Record<string, unknown>) => { patch = p; return q; },
        maybeSingle: async () => ({ data: table === "listings" ? listing : null }),
        then: (ok: (v: unknown) => unknown) => {
          if (table === "orders") return Promise.resolve({ data: orders }).then(ok);
          const matches = filters.every(([k, v]) => listing[k] === v);
          if (patch && matches) { updates.push({ patch, filters }); Object.assign(listing, patch); }
          return Promise.resolve({ data: patch && matches ? [{ id: listing["id"] }] : [], error: null }).then(ok);
        },
      };
      return q;
    };
    return { from, updates };
  }
  it("clears only the three hold markers, once, and only for the paid buyer", async () => {
    const listing = { id: "l1", ...held };
    const d = db(listing, [{ id: "o1", listing_id: "l1", buyer_id: "buyer", payment_status: "paid" }]);
    expect(await reopenListingsAfterOfferSale(d, ["o1"])).toEqual(["l1"]);
    expect(d.updates).toHaveLength(1);
    expect(d.updates[0]!.patch).toEqual({ closed_at: null, closed_by: null, closed_winner_id: null });
    expect(listing.quantity).toBe(3); expect(listing.sold_count).toBe(2);
    // A repeated payment notice changes nothing.
    expect(await reopenListingsAfterOfferSale(d, ["o1"])).toEqual([]);
    expect(d.updates).toHaveLength(1);
  });
  it("leaves a listing alone when its last unit sold or the order is another buyer's", async () => {
    const sold = db({ id: "l1", ...held, sold_count: 3 }, [{ id: "o1", listing_id: "l1", buyer_id: "buyer", payment_status: "paid" }]);
    expect(await reopenListingsAfterOfferSale(sold, ["o1"])).toEqual([]);
    const other = db({ id: "l1", ...held }, [{ id: "o1", listing_id: "l1", buyer_id: "other", payment_status: "paid" }]);
    expect(await reopenListingsAfterOfferSale(other, ["o1"])).toEqual([]);
    expect(await reopenListingsAfterOfferSale(other, [])).toEqual([]);
  });
});
