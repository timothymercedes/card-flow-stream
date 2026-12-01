import { describe, expect, it } from "vitest";
import { buildShippingRevenueReport, labelChoiceAllowed, labelEnvironment, sellerLabelOptions, shippingPosition, type ShippingPositionInput } from "./shippingMargin";

const base: ShippingPositionInput = { division: "marketplace", amountCents: 2800, shippingCents: 800, refundedCents: 0, paymentStatus: "paid", orderStatus: "shipped", shipped: true, labelNetCostCents: [500] };

describe("shipping margin revenue", () => {
  it("buyer pays $8.00, label costs $5.00: $3.00 belongs to PullBid Live", () => {
    expect(shippingPosition(base).targetCents).toBe(300);
  });
  it("a label that costs more than the buyer paid is a PullBid Live shipping expense", () => {
    expect(shippingPosition({ ...base, division: "live", amountCents: 1400, shippingCents: 400, labelNetCostCents: [650] }).targetCents).toBe(-250);
  });
  it("nothing is earned until the order ships; it shows as pending", () => {
    const p = shippingPosition({ ...base, shipped: false, orderStatus: "pending" });
    expect(p.targetCents).toBe(0);
    expect(p.pendingCents).toBe(300);
  });
  it("a voided label (carrier refund confirmed) costs nothing; the replacement label counts once", () => {
    expect(shippingPosition({ ...base, labelNetCostCents: [0, 450] }).targetCents).toBe(350);
  });
  it("a carrier adjustment changes the margin by exactly that amount", () => {
    expect(shippingPosition({ ...base, labelNetCostCents: [620] }).targetCents).toBe(180);
  });
  it("full refund after shipping: buyer shipping returned, the used label becomes an expense", () => {
    expect(shippingPosition({ ...base, paymentStatus: "refunded", refundedCents: 2800 }).targetCents).toBe(-500);
  });
  it("partial refunds reduce merchandise first, then shipping", () => {
    expect(shippingPosition({ ...base, refundedCents: 1000 }).targetCents).toBe(300);
    expect(shippingPosition({ ...base, refundedCents: 2400 }).targetCents).toBe(-100);
  });
  it("cancelled before shipping: no margin; a paid-for label is a loss only once the buyer is refunded", () => {
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled" }).targetCents).toBe(0);
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled", paymentStatus: "refunded", refundedCents: 2800 }).targetCents).toBe(-500);
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled", paymentStatus: "refunded", refundedCents: 2800, labelNetCostCents: [0] }).targetCents).toBe(0);
  });
  it("PB Store / PB Bazaar orders and orders without an app label are not tracked", () => {
    expect(shippingPosition({ ...base, division: null }).targetCents).toBe(0);
    expect(shippingPosition({ ...base, labelNetCostCents: [] }).targetCents).toBe(0);
  });
});

describe("shipping cost privacy for sellers", () => {
  const rates = [
    { objectId: "a", provider: "USPS", service: "Ground Advantage", amount: "5.00", days: 3 },
    { objectId: "b", provider: "USPS", service: "Priority", amount: "8.00", days: 2 },
    { objectId: "c", provider: "UPS", service: "Next Day Air", amount: "42.10", days: 1 },
  ];
  it("seller options never carry the label price", () => {
    const options = sellerLabelOptions(rates, 800);
    expect(JSON.stringify(options)).not.toMatch(/amount|5\.00|8\.00|42\.10/);
    expect(options.map((o) => o.objectId)).toEqual(["a", "b"]);
  });
  it("only options the buyer's shipping covers are offered; the cheapest when none fit", () => {
    expect(sellerLabelOptions(rates, 100).map((o) => o.objectId)).toEqual(["a"]);
    expect(labelChoiceAllowed(4210, 500, 800)).toBe(false);
    expect(labelChoiceAllowed(800, 500, 800)).toBe(true);
    expect(labelChoiceAllowed(500, 500, 0)).toBe(true);
  });
});

describe("label environment and owner report", () => {
  it("test-mode labels are never treated as real money", () => {
    expect(labelEnvironment("shippo_test_abc")).toBe("test");
    expect(labelEnvironment("shippo_live_abc")).toBe("production");
    expect(labelEnvironment(undefined)).toBeNull();
    expect(labelEnvironment("something-else")).toBeNull();
  });
  it("report headline counts real money only and keeps test-mode lines separate", () => {
    const r = buildShippingRevenueReport([
      { division: "marketplace", environment: "production", shipping_collected_cents: 800, label_cost_cents: 500, margin_cents: 300, expense_cents: 0, net_cents: 300, available_cents: 300 },
      { division: "live", environment: "production", shipping_collected_cents: 400, label_cost_cents: 650, margin_cents: 0, expense_cents: 250, net_cents: -250, available_cents: -250 },
      { division: "marketplace", environment: "test", shipping_collected_cents: 800, label_cost_cents: 500, margin_cents: 300, net_cents: 300, available_cents: 300 },
    ]);
    expect(r).toMatchObject({ collectedCents: 1200, labelCostCents: 1150, marginCents: 300, expenseCents: 250, netCents: 50, availableCents: 50 });
    expect(r.lines).toHaveLength(3);
  });
});
