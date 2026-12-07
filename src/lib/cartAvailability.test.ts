import { describe, it, expect } from "vitest";
import { cartOrderSold, payableCartTotals, soldOrderIds } from "./cartAvailability";

const order = { id: "o1", buyer_id: "me", listing_id: "l1", quantity: 1 };
const open = { id: "l1", quantity: 1, sold_count: 0, closed_at: null, closed_by: null, closed_winner_id: null };

describe("cart sold items", () => {
  it("an item still in stock is not sold", () => expect(cartOrderSold(order, open)).toBe(false));
  it("an item someone else paid for is sold", () => {
    expect(cartOrderSold(order, { ...open, sold_count: 1 })).toBe(true);
    expect(cartOrderSold(order, { ...open, sold_count: 1, closed_at: "2026-12-07T00:00:00Z", closed_by: "buy_now" })).toBe(true);
    expect(cartOrderSold(order, { ...open, closed_at: "2026-12-07T00:00:00Z", closed_by: "offer", closed_winner_id: "someone-else" })).toBe(true);
  });
  it("the buyer's own accepted offer stays payable; a traded item does not", () => {
    expect(cartOrderSold(order, { ...open, closed_at: "2026-12-07T00:00:00Z", closed_by: "offer", closed_winner_id: "me" })).toBe(false);
    expect(cartOrderSold(order, { ...open, closed_at: "2026-12-07T00:00:00Z", closed_by: "trade", closed_winner_id: "me" })).toBe(true);
  });
  it("multi-stock listings sell out only when too few are left", () => {
    expect(cartOrderSold({ ...order, quantity: 2 }, { ...open, quantity: 5, sold_count: 3 })).toBe(false);
    expect(cartOrderSold({ ...order, quantity: 2 }, { ...open, quantity: 5, sold_count: 4 })).toBe(true);
  });
  it("live-show wins are never flagged", () => expect(cartOrderSold({ ...order, stream_id: "s" }, { ...open, sold_count: 1 })).toBe(false));
  it("sold items are left out of the items, shipping and total due", () => {
    const items = [{ id: "o1", amount: 10.8, shipping_amount: 0.8 }, { id: "o2", amount: 25, shipping_amount: 0 }];
    expect(soldOrderIds([order, { ...order, id: "o2", listing_id: "l2" }], [open, { ...open, id: "l2", sold_count: 1 }])).toEqual(["o2"]);
    const t = payableCartTotals(items, new Set(["o2"]));
    expect(t).toMatchObject({ soldCount: 1, itemsCents: 1000, shippingCents: 80, totalCents: 1080 });
    expect(t.payable.map((o) => o.id)).toEqual(["o1"]);
  });
});
