import { describe, expect, it } from "vitest";
import { EMPTY_SHORTCUTS, MAX_PINS, cleanSearch, movePin, normalizeShortcuts, rememberSearch, searchShape, togglePin, visitTool } from "./managementShortcuts";

describe("Management Center shortcuts and search", () => {
  it("pins and unpins a tool, keeps the order chosen, and caps the list", () => {
    let s = togglePin(togglePin(EMPTY_SHORTCUTS, "orders"), "support");
    expect(s.pins).toEqual(["orders", "support"]);
    expect(movePin(s, "support", -1).pins).toEqual(["support", "orders"]);
    expect(togglePin(s, "orders").pins).toEqual(["support"]);
    for (let i = 0; i < 20; i++) s = togglePin(s, `tool-${i}`);
    expect(s.pins).toHaveLength(MAX_PINS);
  });
  it("lists recently visited tools newest first, once each", () => {
    const s = visitTool(visitTool(visitTool(EMPTY_SHORTCUTS, "orders"), "support"), "orders");
    expect(s.recent).toEqual(["orders", "support"]);
  });
  it("throws away anything malformed kept on the device", () => {
    expect(normalizeShortcuts({ pins: ["orders", 5, "<script>", "orders"], recent: "x", searches: [" hello ", ""] })).toEqual({ pins: ["orders"], recent: [], searches: ["hello"] });
    expect(normalizeShortcuts(null)).toEqual(EMPTY_SHORTCUTS);
  });
  it("removes accidental spaces from a search", () => {
    expect(cleanSearch("   timmy013120  ")).toBe("timmy013120");
    expect(rememberSearch(EMPTY_SHORTCUTS, "  PB-001002 ").searches).toEqual(["PB-001002"]);
    expect(rememberSearch(rememberSearch(EMPTY_SHORTCUTS, "Timmy"), "timmy").searches).toEqual(["timmy"]);
    expect(rememberSearch(EMPTY_SHORTCUTS, " a ").searches).toEqual([]);
  });
  it("recognises usernames, emails, member IDs and order numbers", () => {
    expect(searchShape("  @timmy013120 ").handle).toBe("timmy013120");
    expect(searchShape(" Owner@Example.com ").email).toBe("owner@example.com");
    expect(searchShape("3F2504E0-4F89-41D3-9A0C-0305E82C3301").uuid).toBe("3f2504e0-4f89-41d3-9a0c-0305e82c3301");
    expect(searchShape(" pb-001002 ").order).toBe("PB-001002");
    // PB Bazaar order numbers are letters and digits (BZ-2BA0E2FBD0); the search must treat them as orders too.
    expect(searchShape(" bz-2ba0e2fbd0 ").order).toBe("BZ-2BA0E2FBD0");
    expect(searchShape("bzzzzz").order).toBeNull();
    expect(searchShape("1002").order).toBe("1002");
    expect(searchShape("pokemon cards").order).toBeNull();
    expect(searchShape("a%_b").handle).toBe("a_b");
  });
});
