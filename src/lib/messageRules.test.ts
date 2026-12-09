import { describe, expect, it } from "vitest";
import {
  canEditOwn, canUnsendOwn, chatBadge, dayKey, dayLabel, groupReceipt, isExtraChatAlert, isMessagingNotice, messageActions, receiptLines, startsNewDay,
  inQuietWindow, messageSoundAllowed, MESSAGE_EDIT_SECONDS, MESSAGE_UNSEND_SECONDS,
} from "./messageRules";

const sent = "2026-12-09T02:00:00.000Z";
const at = (seconds: number) => new Date(sent).getTime() + seconds * 1000;

describe("three-minute message limits", () => {
  it("allows editing only within 180 seconds of the original sent time", () => {
    expect(MESSAGE_EDIT_SECONDS).toBe(180);
    expect(canEditOwn({ created_at: sent }, at(179))).toBe(true);
    expect(canEditOwn({ created_at: sent }, at(180))).toBe(false);
  });
  it("editing never restarts the timer", () => {
    const edited = { created_at: sent, edited_at: new Date(at(170)).toISOString() };
    expect(canEditOwn(edited, at(181))).toBe(false);
    expect(canUnsendOwn(edited, at(181))).toBe(false);
  });
  it("allows unsend for everyone only within 180 seconds", () => {
    expect(MESSAGE_UNSEND_SECONDS).toBe(180);
    expect(canUnsendOwn({ created_at: sent, kind: "voice" }, at(179))).toBe(true);
    expect(canUnsendOwn({ created_at: sent, kind: "voice" }, at(180))).toBe(false);
  });
  it("only text can be edited, and an unsent message can be neither edited nor unsent again", () => {
    expect(canEditOwn({ created_at: sent, kind: "attachment" }, at(10))).toBe(false);
    expect(canEditOwn({ created_at: sent, deleted_at: sent }, at(10))).toBe(false);
    expect(canUnsendOwn({ created_at: sent, deleted_at: sent }, at(10))).toBe(false);
  });
});

describe("message action menu", () => {
  const mine = { created_at: sent, own: true, text: "hello" };
  it("offers edit and unsend to the sender inside three minutes, in the approved order", () => {
    expect(messageActions(mine, at(60))).toEqual(["reply", "copy", "edit", "forward", "react", "info", "delete_for_me", "unsend"]);
  });
  it("after three minutes edit and unsend are gone but Delete for me stays", () => {
    expect(messageActions(mine, at(181))).toEqual(["reply", "copy", "forward", "react", "info", "delete_for_me"]);
  });
  it("never offers edit, unsend or pin on someone else's message to an ordinary member, and offers Report", () => {
    expect(messageActions({ created_at: sent, own: false, text: "hi" }, at(5))).toEqual(["reply", "copy", "forward", "react", "info", "delete_for_me", "report"]);
  });
  it("group administrators can pin, and remove other members' messages at any time", () => {
    expect(messageActions({ created_at: sent, own: false, text: "hi", canPin: true, canModerate: true }, at(9999))).toEqual(["reply", "copy", "forward", "react", "pin", "info", "delete_for_me", "remove", "report"]);
  });
  it("a photo or voice message has nothing to copy or forward", () => {
    expect(messageActions({ created_at: sent, own: true, text: "", kind: "voice" }, at(5))).toEqual(["reply", "react", "info", "delete_for_me", "unsend"]);
  });
  it("an unsent message can only be deleted from the member's own view, and a sending one offers nothing", () => {
    expect(messageActions({ ...mine, deleted_at: sent }, at(5))).toEqual(["delete_for_me"]);
    expect(messageActions({ ...mine, _optimistic: true }, at(5))).toEqual([]);
  });
});

describe("compact times", () => {
  const zone = { timeZone: "America/New_York", locale: "en-US" };
  it("puts a separator only between different calendar days in the member's time zone", () => {
    // 02:00 UTC on Dec 9 is still Dec 8 in New York.
    expect(dayKey(sent, zone)).toBe("2026-12-08");
    expect(startsNewDay("2026-12-09T03:00:00Z", sent, zone)).toBe(false);
    expect(startsNewDay("2026-12-09T06:00:00Z", sent, zone)).toBe(true);
    expect(startsNewDay(sent, null, zone)).toBe(true);
  });
  it("names today and yesterday", () => {
    expect(dayLabel(sent, at(3600), zone)).toBe("Today");
    expect(dayLabel(sent, at(86_400), zone)).toBe("Yesterday");
  });
  it("lists only times that were recorded", () => {
    expect(receiptLines({ sent }, zone).map((l) => l.label)).toEqual(["Sent"]);
    expect(receiptLines({ sent, delivered: sent, read: null, edited: sent }, zone).map((l) => l.label)).toEqual(["Sent", "Delivered", "Last edited"]);
  });
});

describe("group delivery and read marks", () => {
  const later = "2026-12-09T02:05:00.000Z", earlier = "2026-12-09T01:00:00.000Z";
  it("is read only when every other member read it", () => {
    expect(groupReceipt(sent, [{ delivered_at: later, read_at: later }, { delivered_at: later, read_at: later }])).toBe("read");
    expect(groupReceipt(sent, [{ delivered_at: later, read_at: later }, { delivered_at: later, read_at: null }])).toBe("delivered");
  });
  it("is delivered only when it reached every other member, and never invents a mark", () => {
    expect(groupReceipt(sent, [{ delivered_at: later, read_at: null }, { delivered_at: earlier, read_at: null }])).toBe("sent");
    expect(groupReceipt(sent, [])).toBe("sent");
    expect(groupReceipt(sent, [], true)).toBe("sending");
  });
});

describe("messaging alerts are separate from general notifications", () => {
  it("treats private messages, group invitations, group mentions and message reactions as Chat alerts", () => {
    expect(isMessagingNotice({ type: "message", link: "/messages/abc" })).toBe(true);
    expect(isMessagingNotice({ type: "message", link: "/messages?tab=groups" })).toBe(true);
    expect(isMessagingNotice({ type: "mention", link: "/messages/group/abc" })).toBe(true);
    expect(isMessagingNotice({ type: "like", link: "/messages/abc" })).toBe(true);
  });
  it("keeps orders, offers, likes on posts, followers, live and account notices in the general bell", () => {
    for (const n of [{ type: "order", link: "/orders/1" }, { type: "offer", link: "/offers" }, { type: "like", link: "/feed?post=1" }, { type: "follow", link: "/@ann" }, { type: "live", link: "/live/1" }, { type: "security", link: null }, { type: "mention", link: "/live/1" }])
      expect(isMessagingNotice(n)).toBe(false);
  });
  it("adds private, group, invitation and reaction counts into one Chat badge", () => {
    expect(chatBadge({ dm: 2, groups: 3, invitations: 1, alerts: 1 })).toBe(7);
    expect(isExtraChatAlert({ type: "like", link: "/messages/abc" })).toBe(true);
    expect(isExtraChatAlert({ type: "message", link: "/messages/abc" })).toBe(false);
  });
});

describe("message sound", () => {
  const noon = new Date("2026-12-09T12:00:00Z");
  it("plays unless the member switched it off", () => {
    expect(messageSoundAllowed({}, noon)).toBe(true);
    expect(messageSoundAllowed({ event_prefs: { chat: { sound: false } } }, noon)).toBe(false);
  });
  it("stays silent in quiet hours, including a window that crosses midnight, and in Do Not Disturb", () => {
    expect(inQuietWindow("22:00:00", "07:00:00", "23:30")).toBe(true);
    expect(inQuietWindow("22:00:00", "07:00:00", "06:59")).toBe(true);
    expect(inQuietWindow("22:00:00", "07:00:00", "12:00")).toBe(false);
    expect(messageSoundAllowed({ quiet_start: "00:00:00", quiet_end: "23:59:59", timezone: "UTC" }, noon)).toBe(false);
    // 12:00 UTC is 07:00 in New York: inside a 22:00–08:00 window there, outside it in UTC.
    expect(messageSoundAllowed({ quiet_start: "22:00:00", quiet_end: "08:00:00", timezone: "America/New_York" }, noon)).toBe(false);
    expect(messageSoundAllowed({ quiet_start: "22:00:00", quiet_end: "08:00:00", timezone: "UTC" }, noon)).toBe(true);
  });
});
