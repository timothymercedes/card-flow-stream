import { describe, expect, it } from "vitest";
import { checkoutEnvironmentForStatus } from "./paymentConfirmation";
describe("server-confirmed checkout environment", () => {
  it("uses sandbox only when the server confirms ready test credentials", () => {
    expect(checkoutEnvironmentForStatus({ environment: "test", ready: true })).toBe("sandbox");
    expect(checkoutEnvironmentForStatus({ environment: "test", ready: false })).toBeNull();
    expect(checkoutEnvironmentForStatus(null)).toBeNull();
  });
  it("preserves the server-confirmed live environment", () => {
    expect(checkoutEnvironmentForStatus({ environment: "live", ready: true })).toBe("live");
  });
});