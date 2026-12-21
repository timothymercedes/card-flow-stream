import { describe, expect, it } from "vitest";
import { liveNoticeOptIn, withLiveNoticeOptIn, presenceNoticeAllowed } from "@/lib/liveNoticePreference";
import { newActivityState, stepActivity, NOTICE_WINDOW_MS, LEAVE_GRACE_MS } from "@/lib/liveActivity";

describe("separate Live notice consent", () => {
  it("defaults off, including unknown and malformed values", () => {
    for (const prefs of [undefined, null, {}, [], { live_participation: { announce: "true" } }, { live_participation: { announce: false } }]) expect(liveNoticeOptIn(prefs)).toBe(false);
  });
  it("only explicit consent enables notices; alert and profile choices are preserved", () => {
    const prefs = { chat: { sound: false }, live: { email: true } };
    expect(withLiveNoticeOptIn(prefs, true)).toEqual({ ...prefs, live_participation: { announce: true } });
    expect(liveNoticeOptIn(withLiveNoticeOptIn(prefs, true))).toBe(true);
    expect(liveNoticeOptIn(withLiveNoticeOptIn(withLiveNoticeOptIn(prefs, true), false))).toBe(false);
    expect(prefs).toEqual({ chat: { sound: false }, live: { email: true } });
  });
  it("fails closed for old, unknown, opted-out or conflicting devices", () => {
    expect(presenceNoticeAllowed([])).toBe(false);
    expect(presenceNoticeAllowed([{}])).toBe(false);
    expect(presenceNoticeAllowed([{ liveNoticeOptIn: true }, { liveNoticeOptIn: false }])).toBe(false);
    expect(presenceNoticeAllowed([{ liveNoticeOptIn: true, quiet: true }])).toBe(false);
    expect(presenceNoticeAllowed([{ liveNoticeOptIn: true }, { liveNoticeOptIn: true }])).toBe(true);
  });
  it("announces opted-in joins and departures, independently of private profile activity", () => {
    const member = { key: "john", name: "JohnDoe", quiet: !presenceNoticeAllowed([{ liveNoticeOptIn: true }]) };
    let state = stepActivity(newActivityState(), [], 0, "host").state;
    const join = stepActivity(state, [member], NOTICE_WINDOW_MS, "host");
    expect(join.notices.map((n) => n.text)).toEqual(["JohnDoe joined the live."]);
    state = stepActivity(join.state, [], NOTICE_WINDOW_MS + 1, "host").state;
    expect(stepActivity(state, [], NOTICE_WINDOW_MS + 1 + LEAVE_GRACE_MS, "host").notices.map((n) => n.text)).toEqual(["JohnDoe left the live."]);
  });
  it("revoking consent while present does not produce a departure later", () => {
    const member = { key: "john", name: "JohnDoe", quiet: false };
    let state = stepActivity(newActivityState(), [member], 0, "host").state;
    state = stepActivity(state, [{ ...member, quiet: true }], NOTICE_WINDOW_MS, "host").state;
    expect(stepActivity(state, [], NOTICE_WINDOW_MS + LEAVE_GRACE_MS + 1, "host").notices).toEqual([]);
  });
  it("waiting to resolve consent on refresh preserves the reconnection grace period", () => {
    const member = { key: "john", name: "JohnDoe", quiet: false };
    let state = stepActivity(newActivityState(), [member], 0, "host").state;
    state = stepActivity(state, [], 1000, "host").state;
    // The reconnecting page does not track unresolved consent as an explicit quiet entry.
    state = stepActivity(state, [], 5000, "host").state;
    const back = stepActivity(state, [member], NOTICE_WINDOW_MS, "host");
    expect(back.notices).toEqual([]);
    expect(back.state.leaving.size).toBe(0);
    expect(back.state.present.get("john")).toBe("JohnDoe");
  });
});