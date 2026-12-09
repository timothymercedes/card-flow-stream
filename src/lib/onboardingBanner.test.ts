import { describe, expect, it } from "vitest";
import { EXPLORE_ACCOUNT_AGE_MS, hasExplored, pageKind, showPersonalizeBanner, withVisit } from "./onboardingBanner";
import { signupNextStep } from "./authFlow";

const base = { signedIn: true, profileLoaded: true, dismissedOrSaved: false, explored: true };
describe("optional personalization banner", () => {
  it("sends a new member to Home, never straight into a questionnaire", () => {
    expect(signupNextStep({ user: { id: "collector" } })).toBe("home");
  });
  it("is not shown until the member has had a chance to explore", () => {
    expect(showPersonalizeBanner({ ...base, explored: false })).toBe(false);
    expect(showPersonalizeBanner(base)).toBe(true);
  });
  it("never comes back after X or after saving preferences, and is never shown to visitors", () => {
    expect(showPersonalizeBanner({ ...base, dismissedOrSaved: true })).toBe(false);
    expect(showPersonalizeBanner({ ...base, signedIn: false })).toBe(false);
    expect(showPersonalizeBanner({ ...base, profileLoaded: false })).toBe(false);
  });
  it("counts exploring as four different kinds of page, or an account at least a day old", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(hasExplored(3, new Date(now - 60_000).toISOString(), now)).toBe(false);
    expect(hasExplored(4, new Date(now - 60_000).toISOString(), now)).toBe(true);
    expect(hasExplored(0, new Date(now - EXPLORE_ACCOUNT_AGE_MS).toISOString(), now)).toBe(true);
    expect(hasExplored(0, null, now)).toBe(false);
  });
  it("counts each kind of page once and ignores checkout, messaging and live sessions", () => {
    let seen: readonly string[] = [];
    for (const p of ["/", "/market", "/listing/a", "/listing/b", "/checkout", "/messages/x", "/live/123", "/cart"]) seen = withVisit(seen, p);
    expect(seen).toEqual(["/", "/market", "/listing"]);
    expect(pageKind("/messages")).toBeNull();
    expect(pageKind("/live")).toBe("/live");
  });
});
