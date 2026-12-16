import { describe, expect, it } from "vitest";
import { safeReturnTo } from "@/lib/returnTo";

describe("return address after sign-in never carries sign-in credentials", () => {
  it("drops a password-reset fragment", () => {
    expect(safeReturnTo("/#access_token=abc.def.ghi&refresh_token=r1&type=recovery")).toBe("/");
    expect(safeReturnTo("/marketplace?q=cards#refresh_token=r1")).toBe("/marketplace?q=cards");
  });
  it("drops a sign-in error fragment", () => {
    expect(safeReturnTo("/reset-password#error=access_denied&error_code=otp_expired")).toBe("/reset-password");
  });
  it("keeps ordinary anchors and plain addresses", () => {
    expect(safeReturnTo("/help#shipping")).toBe("/help#shipping");
    expect(safeReturnTo("/orders?tab=open")).toBe("/orders?tab=open");
  });
});
