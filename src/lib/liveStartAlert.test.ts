import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIVE_START_ALERT_DAILY_LIMIT, liveStartAlertEligibility, ownsLiveStartAlert } from "./liveStartAlert";

const live = { callerId: "s1", sellerId: "s1", status: "live", isActive: true, endedAt: null, alertsInLastDay: 0 };

describe("live-start alerts cannot be replayed as spam", () => {
  it("allows the owner of a show that is really live", () => {
    expect(liveStartAlertEligibility(live)).toBeNull();
  });
  it("private broadcasts never announce themselves to followers or bookmarkers", () => {
    expect(liveStartAlertEligibility({ ...live, isPrivate: true })).toBe("private-show");
    expect(liveStartAlertEligibility({ ...live, isPrivate: false })).toBeNull();
  });
  it("refuses someone else's show", () => {
    expect(liveStartAlertEligibility({ ...live, callerId: "other" })).toBe("not-owner");
    expect(liveStartAlertEligibility({ ...live, sellerId: null })).toBe("not-owner");
  });
  it.each(["scheduled", "paused", "ended", null])("refuses a show with status %s", (status) => {
    expect(liveStartAlertEligibility({ ...live, status })).toBe("not-live");
  });
  it("refuses an inactive or ended show", () => {
    expect(liveStartAlertEligibility({ ...live, isActive: false })).toBe("not-live");
    expect(liveStartAlertEligibility({ ...live, endedAt: "2026-12-05T00:00:00Z" })).toBe("not-live");
  });
  it("refuses once the daily limit is reached, or when the count is unknown", () => {
    expect(liveStartAlertEligibility({ ...live, alertsInLastDay: LIVE_START_ALERT_DAILY_LIMIT - 1 })).toBeNull();
    expect(liveStartAlertEligibility({ ...live, alertsInLastDay: LIVE_START_ALERT_DAILY_LIMIT })).toBe("daily-limit");
    expect(liveStartAlertEligibility({ ...live, alertsInLastDay: Number.POSITIVE_INFINITY })).toBe("daily-limit");
  });
  it("lets only the first claim for a show send", () => {
    expect(ownsLiveStartAlert("a", "a")).toBe(true);
    expect(ownsLiveStartAlert("b", "a")).toBe(false);
    expect(ownsLiveStartAlert(null, null)).toBe(false);
  });
  it("the handler checks and claims before any push, bell or email is sent", () => {
    const src = readFileSync("src/lib/push.functions.ts", "utf8");
    const fn = src.slice(src.indexOf("export const notifyGoingLive"), src.indexOf("export const sendTestPush"));
    const claim = fn.indexOf("ownsLiveStartAlert(");
    // Another member's planted row for this show can never count as the first claim.
    expect(fn.slice(fn.indexOf('.insert({ event_type: LIVE_START_ALERT_EVENT'), claim)).toContain('.eq("actor_id", sellerId)');
    expect(fn.indexOf("liveStartAlertEligibility(")).toBeGreaterThan(-1);
    expect(fn.indexOf("liveStartAlertEligibility(")).toBeLessThan(claim);
    for (const send of ["sendPushToUsers(", 'from("notifications").insert', "sendTemplateEmail("]) expect(claim).toBeLessThan(fn.indexOf(send));
  });
});
