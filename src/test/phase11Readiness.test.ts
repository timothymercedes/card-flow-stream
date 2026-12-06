import { describe, expect, it } from "vitest";
import * as React from "react";
import { render } from "@react-email/components";
import { captchaSubmission, isCaptchaRefusal } from "@/lib/captchaGate";
import { RecoveryEmail } from "@/lib/email-templates/recovery";
import { SignupEmail } from "@/lib/email-templates/signup";

describe("security check on submit", () => {
  it("never proceeds while the check is running, missing or failed", () => {
    for (const enforcedBySignInService of [false, true]) {
      expect(captchaSubmission({ gate: "blocked", token: "t", enforcedBySignInService })).toEqual({ step: "blocked" });
      expect(captchaSubmission({ gate: "wait", token: null, enforcedBySignInService })).toEqual({ step: "wait" });
      expect(captchaSubmission({ gate: "ready", token: null, enforcedBySignInService })).toEqual({ step: "wait" });
    }
  });
  it("confirms the check on the site first while the sign-in service does not demand it", () => {
    expect(captchaSubmission({ gate: "ready", token: "t", enforcedBySignInService: false })).toEqual({ step: "proceed", preVerify: true, sendToken: null });
  });
  it("sends the unused token to the sign-in service once that service demands it", () => {
    expect(captchaSubmission({ gate: "ready", token: "t", enforcedBySignInService: true })).toEqual({ step: "proceed", preVerify: false, sendToken: "t" });
  });
  it("has no token to send where no check exists (preview hosts)", () => {
    expect(captchaSubmission({ gate: "skip", token: null, enforcedBySignInService: true })).toEqual({ step: "proceed", preVerify: false, sendToken: null });
  });
  it("recognises a refusal from the sign-in service", () => {
    expect(isCaptchaRefusal("captcha verification process failed")).toBe(true);
    expect(isCaptchaRefusal("Invalid login credentials")).toBe(false);
    expect(isCaptchaRefusal(undefined)).toBe(false);
  });
});

describe("sign-in emails", () => {
  it("the reset email names PullBid Live and carries the reset link", async () => {
    const html = await render(React.createElement(RecoveryEmail, { siteName: "PullBid Live", confirmationUrl: "https://pullbidlive.com/reset-link-for-test" }));
    expect(html).toContain("PullBid Live");
    expect(html).toContain("https://pullbidlive.com/reset-link-for-test");
    expect(html).not.toContain("card-flow-stream");
  });
  it("the confirmation email names PullBid Live", async () => {
    const html = await render(React.createElement(SignupEmail, { siteName: "PullBid Live", siteUrl: "https://pullbidlive.com", recipient: "user@example.test", confirmationUrl: "https://pullbidlive.com/confirm-for-test" }));
    expect(html).toContain("PullBid Live");
    expect(html).not.toContain("card-flow-stream");
  });
});
