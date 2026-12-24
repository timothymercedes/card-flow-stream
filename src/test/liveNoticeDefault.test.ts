import { describe, expect, it } from "vitest";
import { liveNoticeMember } from "@/lib/liveNoticePreference";
import { newActivityState, stepActivity, NOTICE_WINDOW_MS, LEAVE_GRACE_MS } from "@/lib/liveActivity";

describe.each(["Flex Live", "Auction Live"])("%s default participation notices", () => {
  it.each(["host", "viewer"])("shows non-opted-in joins and departures to the %s without leaking names", (self) => {
    const member = liveNoticeMember("member", [{ username: "PrivateName", liveNoticeOptIn: false }]);
    let state = stepActivity(newActivityState(), [], 0, self).state;
    const join = stepActivity(state, [member], NOTICE_WINDOW_MS, self);
    expect(join.notices.map((n) => n.text)).toEqual(["Someone joined the live."]);
    state = stepActivity(join.state, [], NOTICE_WINDOW_MS + 1, self).state;
    expect(stepActivity(state, [], NOTICE_WINDOW_MS + 1 + LEAVE_GRACE_MS, self).notices.map((n) => n.text)).toEqual(["Someone left the live."]);
  });
  it("still uses a consented name", () => {
    expect(liveNoticeMember("member", [{ username: "PublicName", liveNoticeOptIn: true }]).name).toBe("PublicName");
  });
  it("keeps conflicting devices anonymous and blocks excluded members", () => {
    const member = liveNoticeMember("blocked", [{ username: "PrivateName", liveNoticeOptIn: true }, { liveNoticeOptIn: false }]);
    expect(member.name).toBe("Someone");
    const state = stepActivity(newActivityState(), [], 0, "host").state;
    expect(stepActivity(state, [member], NOTICE_WINDOW_MS, "host", new Set(["blocked"])).notices).toEqual([]);
  });
  it("does not duplicate anonymous joins when the name resolves or the member reconnects", () => {
    let state = stepActivity(newActivityState(), [liveNoticeMember("member", [{}])], 0, "host").state;
    state = stepActivity(state, [], 1000, "host").state;
    const back = stepActivity(state, [liveNoticeMember("member", [{ username: "PublicName", liveNoticeOptIn: true }])], NOTICE_WINDOW_MS, "host");
    expect(back.notices).toEqual([]);
    expect(back.state.leaving.size).toBe(0);
  });
  it("removes a now-private name from a join still waiting to appear", () => {
    let state = stepActivity(newActivityState(), [], 0, "host").state;
    state = stepActivity(state, [liveNoticeMember("member", [{ username: "PrivateName", liveNoticeOptIn: true }])], 1000, "host").state;
    const changed = stepActivity(state, [liveNoticeMember("member", [{ username: "PrivateName", liveNoticeOptIn: false }])], NOTICE_WINDOW_MS, "host");
    expect(changed.notices.map((notice) => notice.text)).toEqual(["Someone joined the live."]);
  });
});