import { describe, expect, it } from "vitest";
import { APPLE_SIGN_IN_ON_WEB, appleSignInOffered } from "@/lib/appleSignIn";

describe("Apple sign-in is deferred for the web launch", () => {
  it("is not offered on the website", () => { expect(APPLE_SIGN_IN_ON_WEB).toBe(false); expect(appleSignInOffered(false)).toBe(false); });
  it("stays offered inside the iPhone app", () => expect(appleSignInOffered(true)).toBe(true));
  it("returns to the website only when the switch is turned on", () => expect(appleSignInOffered(false, true)).toBe(true));
});
