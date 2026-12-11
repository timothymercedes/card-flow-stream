import { describe, expect, it } from "vitest";
import { bindingShape } from "./realtime";
import { routeShape } from "./perfMonitor";

describe("live-update channels kept across a page change", () => {
  const cart = [{ type: "postgres_changes", filter: { event: "*", schema: "public", table: "orders", filter: "buyer_id=eq.a" } }];
  it("treats the same listeners as interchangeable", () => {
    expect(bindingShape(cart)).toBe(bindingShape([{ ...cart[0]! }]));
  });
  it("never hands a channel to a page listening for a different member or table", () => {
    expect(bindingShape(cart)).not.toBe(bindingShape([{ type: "postgres_changes", filter: { event: "*", schema: "public", table: "orders", filter: "buyer_id=eq.b" } }]));
    expect(bindingShape(cart)).not.toBe(bindingShape([{ type: "postgres_changes", filter: { event: "*", schema: "public", table: "notifications", filter: "buyer_id=eq.a" } }]));
    expect(bindingShape(cart)).not.toBe(bindingShape([...cart, ...cart]));
  });
});
describe("page-to-page timing groups pages of one kind", () => {
  it("folds ids and names out of addresses", () => {
    expect(routeShape("/market/95ec39b9-a2f9-4281-90d8-78e89ec3d646")).toBe("/market/:id");
    expect(routeShape("/@timothy")).toBe("/@:name");
    expect(routeShape("/feed")).toBe("/feed");
  });
});
