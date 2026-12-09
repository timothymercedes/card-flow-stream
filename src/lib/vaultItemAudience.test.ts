import { describe, expect, it } from "vitest";
import { hiddenItemCount, itemAudienceOf, whoSeesVaultItem } from "./vaultItemAudience";

describe("who sees a Vault item", () => {
  it("keeps an Only me item hidden even when the Vault is public", () => {
    expect(whoSeesVaultItem("public", "private")).toBe("private");
  });
  it("keeps every item hidden while the Vault itself is Only me", () => {
    expect(whoSeesVaultItem("private", "public")).toBe("private");
  });
  it("never shows a followers-only Vault's item to everyone", () => {
    expect(whoSeesVaultItem("followers", "public")).toBe("followers");
    expect(whoSeesVaultItem("public", "followers")).toBe("followers");
  });
  it("shows a public item of a public Vault to everyone", () => {
    expect(whoSeesVaultItem("public", "public")).toBe("public");
  });
  it("needs both conditions when the two settings differ", () => {
    expect(whoSeesVaultItem("friends", "followers")).toBe("friends_who_follow");
  });
  it("treats an unknown or missing setting as Only me", () => {
    expect(itemAudienceOf("inherit")).toBe("private");
    expect(itemAudienceOf(null)).toBe("private");
    expect(whoSeesVaultItem("public", undefined)).toBe("private");
  });
  it("counts the items nobody else can see", () => {
    expect(hiddenItemCount("public", [{ visibility: "private" }, { visibility: "public" }, { visibility: null }])).toBe(2);
    expect(hiddenItemCount("private", [{ visibility: "public" }])).toBe(1);
  });
});
