import { describe, expect, it } from "vitest";
import { testBackendAuthEmailAllowed } from "./authEmailRecipients";

describe("sign-in emails outside production", () => {
  it("sends registration confirmation to any real member", () => { expect(testBackendAuthEmailAllowed("signup", "new.member@gmail.com", false)).toBe(true); });
  it("sends password recovery to any real member", () => { expect(testBackendAuthEmailAllowed("recovery", "new.member@gmail.com", false)).toBe(true); });
  it("sends email-change confirmation to any real member (Owner approval Dec 15 2026)", () => { expect(testBackendAuthEmailAllowed("email_change", "new.member@gmail.com", false)).toBe(true); });
  it("keeps other sign-in emails to authorized test recipients", () => {
    expect(testBackendAuthEmailAllowed("invite", "new.member@gmail.com", false)).toBe(false);
    expect(testBackendAuthEmailAllowed("magiclink", "new.member@gmail.com", false)).toBe(false);
    expect(testBackendAuthEmailAllowed("invite", "owner@pullbidlive.com", true)).toBe(true);
  });
  it("never mails made-up test addresses", () => {
    expect(testBackendAuthEmailAllowed("signup", "stage1-buyer@example.invalid", false)).toBe(false);
    expect(testBackendAuthEmailAllowed("recovery", "x@example.com", true)).toBe(false);
  });
});
