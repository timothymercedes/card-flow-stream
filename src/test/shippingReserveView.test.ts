import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShippingReserveView } from "@/components/finance/ShippingReserveDashboard";
import { fixtureData } from "@/lib/shippingReserve.fixture";

const render = (data: Parameters<typeof ShippingReserveView>[0]["data"]) => renderToString(createElement(ShippingReserveView, { data, from: "", to: "", onRange: () => {} })).replace(/<!-- -->/g, "");

describe("Shipping Reserve screen", () => {
  it("shows the twelve indicators with the recorded figures", () => {
    const html = render(fixtureData);
    for (const label of ["Total shipping collected", "Actual shipping expenses", "Gross shipping surplus", "Shipping Reserve balance", "Available for Owner withdrawal", "Pending reconciliation",
      "Outstanding seller shortfalls", "Recovered seller shortfalls", "Disputed shortfalls", "Excessive deduction corrections", "Carrier adjustments", "Total Owner withdrawals"]) expect(html).toContain(label);
    expect(html).toContain("$27.20"); // collected
    expect(html).toContain("$24.00"); // label costs
    expect(html).toContain("-$0.40"); // reconciled balance below zero
    expect(html).not.toContain("Does not balance");
  });
  it("shows dashes, never zeros, while shipping records are not switched on", () => {
    const html = render({ installed: false });
    expect(html).toContain("Shipping records are not switched on yet");
    expect(html).not.toContain("$0.00");
    expect((html.match(/unavailable/g) ?? []).length).toBe(12);
  });
});
