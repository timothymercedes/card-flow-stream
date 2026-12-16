import { describe, it, expect } from "vitest";
import { isCaptchaExemptHost, resetCaptchaRule } from "@/lib/captchaGate";

describe("password reset security check (server rule)", () => {
  const base = { configured: true, enforcedBySignInService: false, exemptHost: false };
  it("refuses an anonymous reset without a token on the real site", () => {
    expect(resetCaptchaRule({ ...base, hasToken: false })).toBe("refuse");
  });
  it("verifies the token on the server when present", () => {
    expect(resetCaptchaRule({ ...base, hasToken: true })).toBe("verify");
  });
  it("hands the token to the sign-in service when it enforces the check", () => {
    expect(resetCaptchaRule({ ...base, enforcedBySignInService: true, hasToken: true })).toBe("service");
    expect(resetCaptchaRule({ ...base, enforcedBySignInService: true, hasToken: false })).toBe("refuse");
  });
  it("skips only on preview/local hosts or when no check is configured", () => {
    expect(resetCaptchaRule({ ...base, exemptHost: true, hasToken: false })).toBe("skip");
    expect(resetCaptchaRule({ ...base, configured: false, hasToken: false })).toBe("skip");
  });
  it("recognizes preview hosts but not the real site", () => {
    expect(isCaptchaExemptHost("id-preview--abc.lovable.app")).toBe(true);
    expect(isCaptchaExemptHost("localhost:8080")).toBe(true);
    expect(isCaptchaExemptHost("pullbidlive.com")).toBe(false);
    expect(isCaptchaExemptHost("pullbid.lovable.app")).toBe(false);
  });
});
