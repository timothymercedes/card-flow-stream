import { describe, expect, it } from "vitest";
import { shiftFlag, shiftsToCheck } from "./staffTimesheet";

const at = (h: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, 0) + h * 3_600_000).toISOString();
const now = Date.parse(at(100));
describe("shifts that need a look", () => {
  it("reminds at 8 hours, marks unusually long at 12 and a forgotten clock-out at 16 while a shift is running", () => {
    expect(shiftFlag({ clock_in: at(93), clock_out: null }, now)).toBeNull();
    expect(shiftFlag({ clock_in: at(92), clock_out: null }, now)).toBe("reminder");
    expect(shiftFlag({ clock_in: at(88), clock_out: null }, now)).toBe("long");
    expect(shiftFlag({ clock_in: at(84), clock_out: null }, now)).toBe("forgotten");
    expect(shiftFlag({ clock_in: at(0.4), clock_out: null }, now)).toBe("forgotten");
  });
  it("marks a finished shift only when it ran 12 hours or more", () => {
    expect(shiftFlag({ clock_in: at(0), clock_out: at(11.9) }, now)).toBeNull();
    expect(shiftFlag({ clock_in: at(0), clock_out: at(12) }, now)).toBe("long");
  });
  it("lists the shifts to check longest first and never changes a recorded time", () => {
    const shifts = [{ id: "a", clock_in: at(0), clock_out: at(13) }, { id: "b", clock_in: at(1), clock_out: null }, { id: "c", clock_in: at(95), clock_out: null }, { id: "d", clock_in: at(50), clock_out: at(58) }];
    const before = JSON.stringify(shifts);
    const list = shiftsToCheck(shifts, now);
    expect(list.map((x) => [x.shift.id, x.flag])).toEqual([["b", "forgotten"], ["a", "long"]]);
    expect(list[0]!.seconds).toBe(99 * 3600);
    expect(JSON.stringify(shifts)).toBe(before);
  });
});
