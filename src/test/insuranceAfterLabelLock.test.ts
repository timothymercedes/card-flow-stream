import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hasShippingLabel, sellerLabelAccessProblem } from "@/lib/shippingStages";

// Once a package is verified or shipped, the label's file address leaves the order. Insurance must still be refused then.
describe("insurance after a label is locked", () => {
  const blocked = (o: Record<string, unknown>) => !!o["label_url"] || hasShippingLabel(o as never) || !!sellerLabelAccessProblem(o as never);
  it("refuses a labelled order whose file address was moved away", () => {
    expect(blocked({ label_url: null, label_transaction_id: "shp_1", status: "pending", payment_status: "paid" })).toBe(true);
    expect(blocked({ label_url: null, shipped_at: "2026-12-30T00:00:00Z", status: "shipped", payment_status: "paid" })).toBe(true);
    expect(blocked({ label_url: null, status: "delivered", payment_status: "paid" })).toBe(true);
  });
  it("still allows a paid order with no label yet", () => {
    expect(blocked({ label_url: null, status: "pending", payment_status: "paid" })).toBe(false);
  });
  it("is the rule the server uses", () => {
    const src = readFileSync("src/lib/insurance.functions.ts", "utf8");
    expect(src).toMatch(/hasShippingLabel\(order as any\) \|\| sellerLabelAccessProblem\(order as any\)/);
  });
});
