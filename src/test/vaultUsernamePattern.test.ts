import { describe, expect, it } from "vitest";
import { exactUsernamePattern } from "@/lib/vaultPublic";

describe("finding a Vault owner by username", () => {
  it("keeps an underscore so the member is still found", () => {
    expect(exactUsernamePattern("iso_seller")).toBe("iso\\_seller");
  });
  it("never lets a visitor's text act as a wildcard", () => {
    expect(exactUsernamePattern("a%b")).toBe("a\\%b");
    expect(exactUsernamePattern("a*b")).toBe("ab");
  });
  it("leaves ordinary usernames unchanged", () => {
    expect(exactUsernamePattern("timmy013120")).toBe("timmy013120");
  });
});
