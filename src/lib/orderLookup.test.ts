import { describe, expect, it } from "vitest";
import { canLookupOrders, normalizeOrderFragment } from "./orderLookup";
import { canOpenStaffTab } from "./staffPortal";

describe("staff order lookup", () => {
  it("every assigned staff role can look up orders", () => {
    for (const r of ["owner", "admin", "moderator", "support"]) {
      expect(canLookupOrders([r])).toBe(true);
      expect(canOpenStaffTab([r], "lookup")).toBe(true);
    }
  });
  it("regular members cannot", () => {
    expect(canLookupOrders(["user"])).toBe(false);
    expect(canOpenStaffTab(["user"], "lookup")).toBe(false);
  });
  it("accepts the last 4 digits and rejects shorter input", () => {
    expect(normalizeOrderFragment(" 4821 ")).toBe("4821");
    expect(normalizeOrderFragment("pb-4821")).toBe("PB-4821");
    expect(normalizeOrderFragment("482")).toBeNull();
    expect(normalizeOrderFragment("%_,4821")).toBe("4821");
  });
});
