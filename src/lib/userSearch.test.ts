import { describe, expect, it } from "vitest";
import { normalizeUserQuery, userSuggestionTarget } from "./userSearch";

describe("user search", () => {
  it("ignores a leading @ so '@meek' finds username meek", () => {
    expect(normalizeUserQuery("  @meek ")).toBe("meek");
  });
  it("sends named stores to their storefront and others to their profile", () => {
    expect(userSuggestionTarget({ username: "a", shop_name: "Shop", is_seller: true }).kind).toBe("store");
    expect(userSuggestionTarget({ username: "b", shop_name: null, is_seller: false }).kind).toBe("profile");
  });
});
