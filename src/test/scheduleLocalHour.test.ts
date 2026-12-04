// The Daily Buyer Digest must go out at 9:00 AM New York time all year.
import { describe, expect, it } from "vitest";
import { localDayKey, parseLocalHourGate, passesLocalHourGate } from "@/lib/scheduleLocalHour";

const NY9 = { timeZone: "America/New_York", localHour: 9 };

describe("9:00 AM New York gate", () => {
  it("winter: runs on the 14:00 UTC call, not the 13:00 UTC call", () => {
    expect(passesLocalHourGate(new Date("2026-12-05T14:00:20Z"), NY9)).toBe(true);
    expect(passesLocalHourGate(new Date("2026-12-05T13:00:20Z"), NY9)).toBe(false);
  });
  it("summer: runs on the 13:00 UTC call, not the 14:00 UTC call", () => {
    expect(passesLocalHourGate(new Date("2027-07-01T13:00:20Z"), NY9)).toBe(true);
    expect(passesLocalHourGate(new Date("2027-07-01T14:00:20Z"), NY9)).toBe(false);
  });
  it("runs exactly once on each daylight-saving change day", () => {
    for (const day of ["2027-03-14", "2027-11-07"]) {
      const runs = [13, 14].filter((h) => passesLocalHourGate(new Date(`${day}T${h}:00:20Z`), NY9));
      expect(runs).toHaveLength(1);
    }
  });
  it("a body without a gate keeps today's behaviour (always runs)", () => {
    expect(parseLocalHourGate({})).toBeNull();
    expect(passesLocalHourGate(new Date("2026-12-05T03:00:00Z"), null)).toBe(true);
  });
  it("a malformed gate is ignored rather than trusted", () => {
    expect(parseLocalHourGate({ timeZone: "Not/AZone", localHour: 9 })).toBeNull();
    expect(parseLocalHourGate({ timeZone: "America/New_York", localHour: 99 })).toBeNull();
  });
  it("the per-day send key follows the New York calendar day", () => {
    expect(localDayKey(new Date("2026-12-05T03:30:00Z"), "America/New_York")).toBe("2026-12-04");
  });
});
