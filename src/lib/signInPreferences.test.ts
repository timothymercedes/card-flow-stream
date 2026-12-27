import { describe, expect, it } from "vitest";
import { QUICK_OFFER_WINDOW_MS, cleanRememberedUsername, opensWithSignIn, quickSignInOffer, sessionShouldEnd, type QuickOfferFacts } from "./signInPreferences";

describe("sign-in choices kept on the device", () => {
  it("remembers only a plain username or email", () => {
    expect(cleanRememberedUsername("  @timmy  ")).toBe("@timmy");
    expect(cleanRememberedUsername("a@b.co")).toBe("a@b.co");
    expect(cleanRememberedUsername("")).toBeNull();
    expect(cleanRememberedUsername("ab")).toBeNull();
    expect(cleanRememberedUsername("two words")).toBeNull();
    expect(cleanRememberedUsername("x".repeat(300))).toBeNull();
  });
  it("ends the sign-in only when the member unticked Keep me signed in and the browser or app was closed since", () => {
    expect(sessionShouldEnd({ keep: "0", open: false })).toBe(true);
    expect(sessionShouldEnd({ keep: "0", open: true })).toBe(false); // refresh, another tab
    expect(sessionShouldEnd({ keep: null, open: false })).toBe(false); // ticked or never touched: stays signed in
    expect(sessionShouldEnd({ keep: "1", open: false })).toBe(false);
  });
});

describe("a page that itself delivers a sign-in", () => {
  const plain = { path: "/", hash: "", search: "", pendingAppSignIn: false };
  it("is never ended by Keep me signed in being off: reset links, sign-in returns, a phone-app sign-in on its way back", () => {
    expect(opensWithSignIn({ ...plain, path: "/reset-password" })).toBe(true);
    expect(opensWithSignIn({ ...plain, hash: "#access_token=x&type=recovery" })).toBe(true);
    expect(opensWithSignIn({ ...plain, path: "/auth/callback", search: "?k=abc" })).toBe(true);
    expect(opensWithSignIn({ ...plain, search: "?code=abc" })).toBe(true);
    expect(opensWithSignIn({ ...plain, search: "?token_hash=abc&type=magiclink" })).toBe(true);
    expect(opensWithSignIn({ ...plain, pendingAppSignIn: true })).toBe(true);
  });
  it("an ordinary first page after the browser was closed is still ended", () => {
    expect(opensWithSignIn(plain)).toBe(false);
    expect(opensWithSignIn({ ...plain, path: "/settings", search: "?section=security" })).toBe(false);
    expect(opensWithSignIn({ ...plain, path: "/auth" })).toBe(false);
  });
});

describe("quick sign-in offer", () => {
  const now = 1_800_000_000_000;
  const yes: QuickOfferFacts = { signedIn: true, offeredAt: now - 5_000, now, deviceCanVerify: true, enabledHere: false, declinedHere: false, path: "/" };
  it("is offered right after a sign-in on a device that can confirm the person", () => {
    expect(quickSignInOffer(yes)).toBe(true);
  });
  it("is never offered without a sign-in just before, or on a later visit", () => {
    expect(quickSignInOffer({ ...yes, offeredAt: null })).toBe(false);
    expect(quickSignInOffer({ ...yes, offeredAt: now - QUICK_OFFER_WINDOW_MS - 1 })).toBe(false);
    expect(quickSignInOffer({ ...yes, offeredAt: now + 60_000 })).toBe(false);
    expect(quickSignInOffer({ ...yes, signedIn: false })).toBe(false);
  });
  it("is never offered where it cannot work, where it is already on, or after Not now", () => {
    expect(quickSignInOffer({ ...yes, deviceCanVerify: false })).toBe(false);
    expect(quickSignInOffer({ ...yes, enabledHere: true })).toBe(false);
    expect(quickSignInOffer({ ...yes, declinedHere: true })).toBe(false);
  });
  it("never interrupts a show, Reels, the sign-in screen or the staff entrance", () => {
    for (const path of ["/live/abc", "/flex/abc", "/reels", "/auth", "/auth/callback", "/admin-control", "/reset-password"]) expect(quickSignInOffer({ ...yes, path }), path).toBe(false);
    expect(quickSignInOffer({ ...yes, path: "/livestock" })).toBe(true);
  });
});
