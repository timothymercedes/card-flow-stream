import { describe, expect, it } from "vitest";
import { LOGIN_ALERT_LINK, LOGIN_ALERT_TYPE, isUnfamiliarDevice, loginAlertBody } from "./loginAlert";

describe("unfamiliar login alerts", () => {
  it("alerts when an account with earlier sign-ins uses a device it never used", () => {
    expect(isUnfamiliarDevice([{ device_hash: "a" }, { device_hash: "b" }], "c")).toBe(true);
  });
  it("does not alert for a known device or for the account's very first sign-in", () => {
    expect(isUnfamiliarDevice([{ device_hash: "a" }], "a")).toBe(false);
    expect(isUnfamiliarDevice([], "a")).toBe(false);
  });
  it("names the country only when it is new, and fits the 500-character notice limit", () => {
    expect(loginAlertBody(true, "BR")).toContain("new country (BR)");
    expect(loginAlertBody(false, "US")).not.toContain("US");
    expect(loginAlertBody(true, null)).not.toContain("country");
    expect(loginAlertBody(true, "BR").length).toBeLessThanOrEqual(500);
  });
  it("uses a notice type the database accepts and an in-app link", () => {
    expect(LOGIN_ALERT_TYPE).not.toBe("security");
    expect(LOGIN_ALERT_LINK.startsWith("/")).toBe(true);
  });
});
