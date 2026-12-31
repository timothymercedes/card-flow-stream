import { describe, expect, it } from "vitest";
import { asPurchaseDivision, bazaarTab, isTestPurchase, orderDivision, orderInPurchaseTab, purchaseInDate, purchaseMatches, visiblePurchases, sortPurchases, tradeTab, type Purchase } from "@/lib/unifiedOrders";

const NOW = Date.parse("2026-12-20T02:00:00Z");
const order = (p: Record<string, unknown> = {}) => ({ id: "1", title: "Charizard Holo", order_number: "PB-001079", amount: 2, created_at: "2026-12-16T10:00:00Z", status: "pending", payment_status: "paid", ...p });
const bz = (status: string, refunds: { state: string; amount_cents: number }[] = []) => ({ status, total_cents: 1172, bazaar_order_refunds: refunds });

describe("My Purchases & Orders", () => {
  it("names the division each purchase came from", () => {
    expect(orderDivision(order(), false)).toBe("marketplace");
    expect(orderDivision(order({ stream_id: "s1" }), false)).toBe("live");
    expect(orderDivision(order({ company_retail: true }), false)).toBe("pb_store");
    expect(orderDivision(order(), true)).toBe("pickup");
    expect(asPurchaseDivision("bazaar")).toBe("bazaar");
    expect(asPurchaseDivision("nonsense")).toBe("all");
    expect(asPurchaseDivision("pb_hub")).toBe("pb_store");
  });
  it("opens the exact delivered/refunded status records even from an active-order section", () => {
    const rows: Purchase[] = [
      { kind: "order", key: "delivered", division: "marketplace", at: null, amount: 2.8, order: order({ status: "delivered" }), pickup: false },
      { kind: "order", key: "refunded", division: "marketplace", at: null, amount: 9, order: order({ payment_status: "refunded", status: "cancelled" }), pickup: false },
      { kind: "order", key: "active", division: "marketplace", at: null, amount: 1, order: order(), pickup: false },
    ];
    expect(visiblePurchases(rows, "orders", "delivered").map(p => p.key)).toEqual(["delivered"]);
    expect(visiblePurchases(rows, "orders", "refunded").map(p => p.key)).toEqual(["refunded"]);
    // All holds every state, counted from the same rows as each status beside it.
    expect(visiblePurchases(rows, "orders", "all").map(p => p.key)).toEqual(["delivered", "refunded", "active"]);
    expect(visiblePurchases(rows, "history", "all").map(p => p.key)).toEqual(["delivered", "refunded"]);
    for (const section of ["orders", "history", "tracking", "payment", "pickup"]) for (const tab of ["processing", "shipped", "delivered", "cancelled", "refunded"] as const)
      expect(visiblePurchases(rows, section, "all").length).toBeGreaterThanOrEqual(visiblePurchases(rows, section, tab).length);
    expect(visiblePurchases(rows, "tracking", "delivered")).toEqual([]);
  });
  it("keeps each order in one status group", () => {
    expect(orderInPurchaseTab(order(), "processing", false)).toBe(true);
    expect(orderInPurchaseTab(order(), "processing", true)).toBe(false);
    expect(orderInPurchaseTab(order(), "ready_pickup", true)).toBe(true);
    expect(orderInPurchaseTab(order({ status: "delivered" }), "ready_pickup", true)).toBe(false);
    expect(orderInPurchaseTab(order({ payment_status: "awaiting_payment" }), "ready_pickup", true)).toBe(false);
    expect(orderInPurchaseTab(order({ status: "shipped" }), "shipped", false)).toBe(true);
    expect(orderInPurchaseTab(order({ stream_id: "s1", payment_status: "failed" }), "payment", false)).toBe(true);
    expect(orderInPurchaseTab(order({ status: "cancelled", payment_status: "refunded" }), "refunded", false)).toBe(true);
    expect(orderInPurchaseTab(order({ status: "cancelled", payment_status: "refunded" }), "cancelled", false)).toBe(false);
  });
  it("reads a PB Bazaar order's group from its own status", () => {
    expect(bazaarTab(bz("pending_payment"))).toBe("awaiting");
    expect(bazaarTab(bz("awaiting_fulfillment_approval"))).toBe("processing");
    expect(bazaarTab(bz("fulfillment_authorized"))).toBe("processing");
    expect(bazaarTab(bz("shipped"))).toBe("shipped");
    expect(bazaarTab(bz("delivered"))).toBe("delivered");
    expect(bazaarTab(bz("expired"))).toBe("cancelled");
  });
  it("calls a PB Bazaar order refunded only when confirmed refunds cover the whole order", () => {
    expect(bazaarTab(bz("canceled", [{ state: "confirmed", amount_cents: 1172 }]))).toBe("refunded");
    expect(bazaarTab(bz("canceled", [{ state: "requested", amount_cents: 1172 }]))).toBe("cancelled");
    expect(bazaarTab(bz("delivered", [{ state: "confirmed", amount_cents: 500 }]))).toBe("delivered");
  });
  it("marks test-mode purchases as test orders", () => {
    expect(isTestPurchase({ environment: "sandbox" })).toBe(true);
    expect(isTestPurchase({ environment: "live" })).toBe(false);
  });
  it("lists a trade still being negotiated under All only", () => {
    expect(tradeTab("pending")).toBeNull();
    expect(tradeTab("accepted")).toBe("processing");
    expect(tradeTab("completed")).toBe("delivered");
    expect(tradeTab("declined")).toBe("cancelled");
  });
  it("filters by purchase date", () => {
    expect(purchaseInDate("2026-12-01T00:00:00Z", "30d", NOW)).toBe(true);
    expect(purchaseInDate("2026-11-15T00:00:00Z", "30d", NOW)).toBe(false);
    expect(purchaseInDate("2026-11-15T00:00:00Z", "90d", NOW)).toBe(true);
    expect(purchaseInDate("2026-01-02T00:00:00Z", "year", NOW)).toBe(true);
    expect(purchaseInDate("2025-12-31T00:00:00Z", "older", NOW)).toBe(true);
    expect(purchaseInDate(null, "30d", NOW)).toBe(false);
    expect(purchaseInDate(null, "any", NOW)).toBe(true);
  });
  it("searches every division by product name or order number and sorts trades last by price", () => {
    const list: Purchase[] = [
      { kind: "order", key: "order:1", division: "marketplace", at: "2026-12-16T10:00:00Z", amount: 2, order: order(), pickup: false },
      { kind: "bazaar", key: "bazaar:1", division: "bazaar", at: "2026-12-20T02:16:00Z", amount: 11.72, bazaar: {}, tab: "processing", search: ["BZ-A4D5FC7BD2", "Portable Shaver"] },
      { kind: "trade", key: "trade:1", division: "trade", at: "2026-12-18T00:00:00Z", amount: 0, trade: {}, tab: null, search: ["Pikachu", "timmy013120"] },
    ];
    const f = { division: "all" as const, tab: "all" as const, date: "any" as const, nowMs: NOW };
    expect(list.filter((p) => purchaseMatches(p, { ...f, query: "bz-a4d5" })).map((p) => p.key)).toEqual(["bazaar:1"]);
    expect(list.filter((p) => purchaseMatches(p, { ...f, query: "shaver" })).map((p) => p.key)).toEqual(["bazaar:1"]);
    expect(list.filter((p) => purchaseMatches(p, { ...f, query: "PB-001079" })).map((p) => p.key)).toEqual(["order:1"]);
    expect(list.filter((p) => purchaseMatches(p, { ...f, query: "", division: "trade" })).map((p) => p.key)).toEqual(["trade:1"]);
    expect(list.filter((p) => purchaseMatches(p, { ...f, query: "", tab: "processing" })).map((p) => p.key)).toEqual(["order:1", "bazaar:1"]);
    expect(sortPurchases(list, "newest").map((p) => p.key)).toEqual(["bazaar:1", "trade:1", "order:1"]);
    expect(sortPurchases(list, "price_low").map((p) => p.key)).toEqual(["order:1", "bazaar:1", "trade:1"]);
  });
});
