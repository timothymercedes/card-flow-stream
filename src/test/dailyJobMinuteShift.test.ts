// The proposed move of the daily digest from minute :00 to minute :03 keeps exactly one 9 AM New York run per day.
import { describe, expect, it } from "vitest";
import { localHourIn, parseLocalHourGate, passesLocalHourGate } from "@/lib/scheduleLocalHour";

const gate = parseLocalHourGate({ timeZone: "America/New_York", localHour: 9 });
describe("daily digest at 13:03 / 14:03 UTC", () => {
  for (const year of [2027, 2028]) {
    it(`${year}: one run per day, at 9 AM New York, with up to 30 s of scheduler spread`, () => {
      for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d = new Date(d.getTime() + 86400_000)) {
        for (const spread of [0, 29_000]) {
          const a = new Date(d.getTime() + 13 * 3600_000 + 180_000 + spread), b = new Date(d.getTime() + 14 * 3600_000 + 180_000 + spread);
          const ra = passesLocalHourGate(a, gate), rb = passesLocalHourGate(b, gate);
          expect([ra, rb].filter(Boolean), d.toISOString()).toHaveLength(1);
          expect(localHourIn(ra ? a : b, "America/New_York")).toBe(9);
        }
      }
    });
  }
});
