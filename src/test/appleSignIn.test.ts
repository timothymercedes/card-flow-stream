import { describe, expect, it } from "vitest";
import { APPLE_SIGN_IN_ON_WEB, appleSignInOffered } from "@/lib/appleSignIn";

describe("Apple sign-in is offered everywhere (Owner, Dec 26 2026)", () => {
  it("is offered on the website and in the Android app", () => { expect(APPLE_SIGN_IN_ON_WEB).toBe(true); expect(appleSignInOffered(false)).toBe(true); });
  it("stays offered inside the iPhone app", () => expect(appleSignInOffered(true)).toBe(true));
  it("can still be switched off for the website without removing it from the iPhone app", () => { expect(appleSignInOffered(false, false)).toBe(false); expect(appleSignInOffered(true, false)).toBe(true); });
});
