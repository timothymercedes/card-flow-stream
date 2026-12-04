import { describe, expect, it } from "vitest";
import { cjQuotaPausedUntil } from "@/lib/suppliers/cjQuotaPause";

const now = Date.parse("2026-12-04T23:10:00Z");
const err = "Insufficient API points. Used today: 97260, Remaining: 0, Required: 50.";
describe("cjQuotaPausedUntil", () => {
  it("pauses for 15 minutes after CJ reports the daily allowance is used up", () => {
    expect(cjQuotaPausedUntil({ lastError: err, lastRunAt: "2026-12-04T23:05:00Z", now })).toBe(Date.parse("2026-12-04T23:20:00Z"));
  });
  it("tries again once 15 minutes have passed", () => {
    expect(cjQuotaPausedUntil({ lastError: err, lastRunAt: "2026-12-04T22:55:00Z", now })).toBeNull();
  });
  it("does not pause for other errors, no error, or an unreadable time", () => {
    expect(cjQuotaPausedUntil({ lastError: "qualify: timeout", lastRunAt: "2026-12-04T23:09:00Z", now })).toBeNull();
    expect(cjQuotaPausedUntil({ lastError: null, lastRunAt: "2026-12-04T23:09:00Z", now })).toBeNull();
    expect(cjQuotaPausedUntil({ lastError: err, lastRunAt: "not a date", now })).toBeNull();
  });
});
