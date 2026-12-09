import { describe, expect, it } from "vitest";
import { dndIsOn, dndSince, dndTurnOff, dndTurnOn, type QuietPrefs } from "./doNotDisturb";

const at = "2026-12-09T00:10:00.000Z";
const none: QuietPrefs = { quiet_start: null, quiet_end: null, event_prefs: null };
const night: QuietPrefs = { quiet_start: "22:00:00", quiet_end: "07:00:00", event_prefs: { live_start: { push: false } } };
const apply = (p: QuietPrefs, patch: ReturnType<typeof dndTurnOn>): QuietPrefs => ({ ...p, ...patch });

describe("Do Not Disturb", () => {
  it("is off until switched on, including for a member with ordinary quiet hours", () => {
    expect(dndIsOn(none)).toBe(false);
    expect(dndIsOn(night)).toBe(false);
    expect(dndIsOn({ quiet_start: "00:00:00", quiet_end: "23:59:59", event_prefs: {} })).toBe(false);
  });
  it("silences the whole day and keeps the member's other notification choices", () => {
    const on = apply(night, dndTurnOn(night, at));
    expect([on.quiet_start, on.quiet_end]).toEqual(["00:00:00", "23:59:59"]);
    expect(on.event_prefs?.["live_start"]).toEqual({ push: false });
    expect(dndIsOn(on)).toBe(true);
    expect(dndSince(on)).toBe(at);
  });
  it("gives back the member's own quiet hours when switched off", () => {
    const off = apply(night, dndTurnOff(apply(night, dndTurnOn(night, at))));
    expect(off).toEqual(night);
  });
  it("gives back no quiet hours to a member who had none", () => {
    const off = apply(none, dndTurnOff(apply(none, dndTurnOn(none, at))));
    expect([off.quiet_start, off.quiet_end, off.event_prefs]).toEqual([null, null, {}]);
  });
  it("switching on twice does not forget the original quiet hours", () => {
    const once = apply(night, dndTurnOn(night, at));
    const twice = apply(once, dndTurnOn(once, "2026-12-09T05:00:00.000Z"));
    expect(dndSince(twice)).toBe(at);
    expect(apply(twice, dndTurnOff(twice))).toEqual(night);
  });
  it("ends when the member sets quiet hours by hand, and switching off then changes nothing they chose", () => {
    const on = apply(none, dndTurnOn(none, at));
    const edited: QuietPrefs = { ...on, quiet_start: "21:00:00", quiet_end: "06:00:00" };
    expect(dndIsOn(edited)).toBe(false);
    const off = dndTurnOff(edited);
    expect([off.quiet_start, off.quiet_end]).toEqual(["21:00:00", "06:00:00"]);
  });
});
