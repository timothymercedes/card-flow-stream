import { describe, expect, it } from "vitest";
import { LIVE_NOTE_MINUTES, noteSecondsLeft, noteCountdown, validLiveNote } from "@/lib/liveNoteRules";
describe("Timed live chat notes", () => {
  it("allows each whole-minute duration from 1 through 10", () => {
    expect(LIVE_NOTE_MINUTES).toEqual([1,2,3,4,5,6,7,8,9,10]);
    for (const minutes of LIVE_NOTE_MINUTES) expect(validLiveNote("Shipping deal", minutes)).toBe(true);
    for (const minutes of [0,11,1.5,NaN]) expect(validLiveNote("Shipping deal", minutes)).toBe(false);
  });
  it("requires real note content and limits it to 200 characters", () => {
    expect(validLiveNote("   ", 5)).toBe(false);
    expect(validLiveNote("x".repeat(200), 5)).toBe(true);
    expect(validLiveNote("x".repeat(201), 5)).toBe(false);
  });
  it("expires on server time even if a browser clock differs", () => {
    const now = "2026-12-21T01:00:00Z", expires = "2026-12-21T01:05:00Z";
    expect(noteSecondsLeft(expires, now, 0)).toBe(300);
    expect(noteSecondsLeft(expires, now, 15000)).toBe(285);
    expect(noteSecondsLeft(expires, now, 300000)).toBe(0);
    expect(noteSecondsLeft(expires, now, 600000)).toBe(0);
    expect(noteSecondsLeft("bad", now, 0)).toBe(0);
    expect(noteCountdown(285)).toBe("4:45");
  });
});
