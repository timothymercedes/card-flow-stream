import { describe, expect, it } from "vitest";
import { buildShippingRevenueReport, labelChoiceAllowed, labelEnvironment, sellerLabelOptions, shippingPosition, type ShippingPositionInput } from "./shippingMargin";

const base: ShippingPositionInput = { division: "marketplace", amountCents: 2800, shippingCents: 800, refundedCents: 0, paymentStatus: "paid", orderStatus: "shipped", shipped: true, labelNetCostCents: [500] };

describe("shipping margin revenue", () => {
  it("buyer pays $8.00, label costs $5.00: $3.00 belongs to PullBid Live", () => {
    expect(shippingPosition(base).targetCents).toBe(300);
  });
  it("single card charged $0.80, label $2.00: the $1.20 is the seller's shortfall, not a PullBid Live expense", () => {
    const p = shippingPosition({ ...base, amountCents: 580, shippingCents: 80, labelNetCostCents: [200], sellerAssigned: true });
    expect(p).toMatchObject({ shortfallCents: 120, sellerShortfallCents: 120, platformExpenseCents: 0, underReviewCents: 0, targetCents: 0 });
  });
  it("free shipping chosen by the seller: the whole label is the seller's shortfall", () => {
    expect(shippingPosition({ ...base, amountCents: 2000, shippingCents: 0, labelNetCostCents: [450], sellerAssigned: true })).toMatchObject({ sellerShortfallCents: 450, targetCents: 0 });
  });
  it("a shortfall not yet assigned (carrier adjustment, refund, cancellation) is under review: charged to nobody", () => {
    expect(shippingPosition({ ...base, labelNetCostCents: [1050] })).toMatchObject({ shortfallCents: 250, underReviewCents: 250, sellerShortfallCents: 0, platformExpenseCents: 0, targetCents: 0 });
  });
  it("only a verified PullBid Live error becomes a PullBid Live shipping expense; a split leaves the rest with the seller", () => {
    expect(shippingPosition({ ...base, labelNetCostCents: [950], platformShareCents: 150, sellerAssigned: true })).toMatchObject({ platformExpenseCents: 150, sellerShortfallCents: 0, targetCents: -150 });
    expect(shippingPosition({ ...base, labelNetCostCents: [1000], platformShareCents: 80, sellerAssigned: true })).toMatchObject({ platformExpenseCents: 80, sellerShortfallCents: 120, targetCents: -80 });
    expect(shippingPosition({ ...base, labelNetCostCents: [850], platformShareCents: 999, sellerAssigned: true }).targetCents).toBe(-50);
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
  it("full refund after shipping: the margin is taken back and the used label goes to review", () => {
    expect(shippingPosition({ ...base, paymentStatus: "refunded", refundedCents: 2800 })).toMatchObject({ targetCents: 0, underReviewCents: 500 });
  });
  it("partial refunds reduce merchandise first, then shipping", () => {
    expect(shippingPosition({ ...base, refundedCents: 1000 }).targetCents).toBe(300);
    expect(shippingPosition({ ...base, refundedCents: 2400 })).toMatchObject({ targetCents: 0, underReviewCents: 100 });
  });
  it("cancelled before shipping: no margin; a paid-for label goes to review once the buyer is refunded", () => {
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled" }).targetCents).toBe(0);
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled", paymentStatus: "refunded", refundedCents: 2800 })).toMatchObject({ targetCents: 0, underReviewCents: 500 });
    expect(shippingPosition({ ...base, shipped: false, orderStatus: "cancelled", paymentStatus: "refunded", refundedCents: 2800, labelNetCostCents: [0] })).toMatchObject({ targetCents: 0, shortfallCents: 0 });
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
    const options = sellerLabelOptions(rates);
    expect(JSON.stringify(options)).not.toMatch(/amount|5\.00|8\.00|42\.10/);
  });
  it("PullBid Live picks: the seller is given only the cheapest suitable label, whatever order the carrier lists them in", () => {
    expect(sellerLabelOptions(rates).map((o) => o.objectId)).toEqual(["a"]);
    expect(sellerLabelOptions([...rates].reverse()).map((o) => o.objectId)).toEqual(["a"]);
    expect(sellerLabelOptions([{ objectId: "z", amount: "0" }])).toEqual([]);
  });
  it("the server refuses any label dearer than the cheapest one", () => {
    expect(labelChoiceAllowed(800, 500)).toBe(false);
    expect(labelChoiceAllowed(4210, 500)).toBe(false);
    expect(labelChoiceAllowed(500, 500)).toBe(true);
    expect(labelChoiceAllowed(0, 500)).toBe(false);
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
      { division: "live", environment: "production", shipping_collected_cents: 400, label_cost_cents: 650, margin_cents: 0, expense_cents: 0, net_cents: 0, available_cents: -250, seller_shortfall_cents: 250, shortfall_outstanding_cents: 250 },
      { division: "marketplace", environment: "test", shipping_collected_cents: 800, label_cost_cents: 500, margin_cents: 300, net_cents: 300, available_cents: 300, seller_shortfall_cents: 999 },
    ]);
    expect(r).toMatchObject({ collectedCents: 1200, labelCostCents: 1150, marginCents: 300, expenseCents: 0, netCents: 300, availableCents: 50, sellerShortfallCents: 250, underReviewCents: 0, shortfallOutstandingCents: 250 });
    expect(r.lines).toHaveLength(3);
  });
});
