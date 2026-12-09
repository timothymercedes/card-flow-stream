import { describe, expect, it } from "vitest";
import { safeAuthReturnTo, signupNextStep } from "./authFlow";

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
});