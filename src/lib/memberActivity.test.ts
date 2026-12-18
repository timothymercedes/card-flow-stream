import { describe, expect, it } from "vitest";
import { ACTIVE_MS, IDLE_LIMIT_MS, RECENT_MS, activityState, isActivityVisibility, isMissingActivityStep, nextActivityChange, shouldReportActivity, shownActivity } from "./memberActivity";

const now = Date.parse("2026-12-18T12:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("member activity status", () => {
  it("is green while a device reported within 150 seconds, then yellow until 15 minutes, then gray", () => {
    expect(activityState(ago(1_000), now)).toBe("active");
    expect(activityState(ago(ACTIVE_MS - 1), now)).toBe("active");
    expect(activityState(ago(ACTIVE_MS), now)).toBe("recent");
    expect(activityState(ago(RECENT_MS - 1), now)).toBe("recent");
    expect(activityState(ago(RECENT_MS), now)).toBe("offline");
    expect(activityState(null, now)).toBe("offline");
    expect(activityState("not a time", now)).toBe("offline");
  });

  it("knows when the colour changes next without asking the server", () => {
    expect(nextActivityChange(ago(10_000), now)).toBe(now - 10_000 + ACTIVE_MS);
    expect(nextActivityChange(ago(ACTIVE_MS + 5), now)).toBe(now - ACTIVE_MS - 5 + RECENT_MS);
    expect(nextActivityChange(ago(RECENT_MS + 1), now)).toBeNull();
    expect(nextActivityChange(null, now)).toBeNull();
  });

  it("does not count staying signed in as activity", () => {
    expect(shouldReportActivity({ visible: true, lastInteractionAt: now - 1_000, watchingLive: false, now })).toBe(true);
    expect(shouldReportActivity({ visible: true, lastInteractionAt: now - IDLE_LIMIT_MS, watchingLive: false, now })).toBe(false);
    expect(shouldReportActivity({ visible: false, lastInteractionAt: now, watchingLive: false, now })).toBe(false);
  });

  it("counts watching a live show on a visible page as activity, and never in the background", () => {
    expect(shouldReportActivity({ visible: true, lastInteractionAt: now - 60 * 60_000, watchingLive: true, now })).toBe(true);
    expect(shouldReportActivity({ visible: false, lastInteractionAt: now - 60 * 60_000, watchingLive: true, now })).toBe(false);
  });

  it("shows no indicator for a hidden member instead of calling them offline", () => {
    expect(shownActivity(false, null, now)).toBe("none");
    expect(shownActivity(false, undefined, now)).toBe("none");
    expect(shownActivity(false, { beatAt: null }, now)).toBe("offline");
  });

  it("keeps the public LIVE badge apart from the activity setting", () => {
    expect(shownActivity(true, null, now)).toBe("live");
    expect(shownActivity(true, { beatAt: ago(1_000) }, now)).toBe("live");
  });

  it("accepts only the four audiences and recognises a step that is not applied yet", () => {
    expect(["everyone", "followers", "mutual", "nobody"].every(isActivityVisibility)).toBe(true);
    expect(isActivityVisibility("friends")).toBe(false);
    expect(isMissingActivityStep({ code: "PGRST202", message: "" })).toBe(true);
    expect(isMissingActivityStep({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingActivityStep(null)).toBe(false);
  });
});
