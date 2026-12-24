import { describe, expect, it } from "vitest";
import { liveNoticeMember } from "@/lib/liveNoticePreference";
import { activityLine, newActivityState, stepActivity, NOTICE_WINDOW_MS, LEAVE_GRACE_MS } from "@/lib/liveActivity";

describe.each(["Flex Live", "Auction Live"])("%s join and leave lines", () => {
  it.each(["host", "viewer"])("shows the member's username to the %s without any opt-in", (self) => {
    const member = liveNoticeMember("member-id", [{ username: "johndoe" }]);
    let state = stepActivity(newActivityState(), [], 0, self).state;
    const join = stepActivity(state, [member], NOTICE_WINDOW_MS, self);
    expect(join.notices.map((n) => n.text)).toEqual(["johndoe joined live"]);
    expect(join.notices[0]?.members).toEqual([{ key: "member-id", name: "johndoe" }]);
    state = stepActivity(join.state, [], NOTICE_WINDOW_MS + 1, self).state;
    const left = stepActivity(state, [], NOTICE_WINDOW_MS + 1 + LEAVE_GRACE_MS, self).notices;
    expect(left.map((n) => n.text)).toEqual(["johndoe left live"]);
    expect(left[0]?.members).toEqual([{ key: "member-id", name: "johndoe" }]);
  });
  it("never says Someone: the old opt-in no longer hides a name", () => {
    expect(liveNoticeMember("m", [{ username: "johndoe", liveNoticeOptIn: false, quiet: true } as { username: string }]).name).toBe("johndoe");
    expect(liveNoticeMember("m", [{ username: "viewer" }, { username: "johndoe" }]).name).toBe("johndoe");
  });
  it("waits for a real name instead of announcing a nameless member", () => {
    const state = stepActivity(newActivityState(), [], 0, "host").state;
    expect(stepActivity(state, [liveNoticeMember("m", [{ username: "viewer" }])], NOTICE_WINDOW_MS, "host").notices).toEqual([]);
    expect(stepActivity(state, [liveNoticeMember("m", [{}])], NOTICE_WINDOW_MS, "host").notices).toEqual([]);
  });
  it("never announces guests, blocked or removed members", () => {
    const state = stepActivity(newActivityState(), [], 0, "host").state;
    const roster = [liveNoticeMember("guest-1", [{ username: "visitor" }]), liveNoticeMember("blocked", [{ username: "blockedone" }])];
    expect(stepActivity(state, roster, NOTICE_WINDOW_MS, "host", new Set(["blocked"])).notices).toEqual([]);
  });
  it("does not announce a brief reconnection twice", () => {
    const member = liveNoticeMember("m", [{ username: "johndoe" }]);
    let state = stepActivity(newActivityState(), [member], 0, "host").state;
    state = stepActivity(state, [], 1000, "host").state;
    const back = stepActivity(state, [member], NOTICE_WINDOW_MS, "host");
    expect(back.notices).toEqual([]);
    expect(back.state.leaving.size).toBe(0);
  });
  it("names two people, then counts the rest, and each shown name keeps its account", () => {
    const people = ["ann", "bob", "cy", "dee"].map((n) => liveNoticeMember(`id-${n}`, [{ username: n }]));
    const state = stepActivity(newActivityState(), [], 0, "host").state;
    const notice = stepActivity(state, people, NOTICE_WINDOW_MS, "host").notices[0];
    expect(notice?.text).toBe("ann, bob and 2 others joined live");
    expect(activityLine("join", notice?.names ?? [])).toEqual({ shown: ["ann", "bob"], rest: 2, verb: "joined live" });
    expect(notice?.members.slice(0, 2)).toEqual([{ key: "id-ann", name: "ann" }, { key: "id-bob", name: "bob" }]);
  });
});
