import { describe, expect, it } from "vitest";
import { normalizeAuthIdentifier, validateResetRedirect, safeAuthReturnTo, signupNextStep } from "./authFlow";

describe("authentication completion", () => {
  it("keeps unconfirmed signups out of onboarding", () => {
    expect(signupNextStep(null)).toBe("confirm-email");
  });
  it("lets a new member with a session straight into the site", () => {
    expect(signupNextStep({ user: { id: "collector" } })).toBe("home");
  });
  it("retains same-origin destinations and filters", () => {
    expect(safeAuthReturnTo("/vault?category=sports", "https://pullbidlive.com")).toBe("/vault?category=sports");
  });
  it("returns Create Trade sign-ins to the open trade form", () => {
    expect(safeAuthReturnTo("/trades?create=true", "https://pullbidlive.com")).toBe("/trades?create=true");
  });
  it("rejects external and sign-in-loop destinations", () => {
    expect(safeAuthReturnTo("//evil.example/vault", "https://pullbidlive.com")).toBe("/");
    expect(safeAuthReturnTo("/auth?returnTo=/auth", "https://pullbidlive.com")).toBe("/");
  });
  it("accepts either a registered email or username without conflating their formats", () => {
    expect(normalizeAuthIdentifier(" Stage1_Test_Seller ")).toEqual({ kind: "username", value: "stage1_test_seller" });
    expect(normalizeAuthIdentifier("@MeekM")).toEqual({ kind: "username", value: "meekm" });
    expect(normalizeAuthIdentifier(" Buyer@Example.INVALID ")).toEqual({ kind: "email", value: "buyer@example.invalid" });
  });
  it("bounds and strips unsafe username input", () => {
    expect(normalizeAuthIdentifier("@user name<script>").value).toBe("usernamescript");
    expect(normalizeAuthIdentifier("@").value).toBe("");
  });
});
describe("recovery destination boundary", () => {
  const origin = "https://team-test.lovable.app";
  it("keeps the exact approved recovery page", () => expect(validateResetRedirect(`${origin}/reset-password`, [origin])).toBe(`${origin}/reset-password`));
  it("rejects external hosts, other pages, credentials and appended destinations", () => {
    for (const url of ["https://evil.example/reset-password", `${origin}/auth`, `${origin}/reset-password?next=https://evil.example`, `${origin}/reset-password#other`, "https://user@team-test.lovable.app/reset-password"]) expect(() => validateResetRedirect(url, [origin])).toThrow("Invalid recovery destination");
  });
});
