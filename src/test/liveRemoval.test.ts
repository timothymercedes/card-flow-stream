import { describe, expect, it } from "vitest";
import { liveActionRow, liveRestriction, removedMembers } from "@/lib/liveRemoval";

const act = (target: string, action: string, at: string, expires_at: string | null = null) => ({ target_user_id: target, target_username: target, action, created_at: at, expires_at });
const NOW = Date.parse("2026-12-21T02:10:00Z");

describe("removal from one live show", () => {
  it("a removed member is removed until let back in", () => {
    const rows = [act("u", "ban", "2026-12-21T02:00:00Z")];
    expect(liveRestriction(rows, "u", NOW)).toBe("removed");
    expect(liveRestriction([...rows, act("u", "unban", "2026-12-21T02:05:00Z")], "u", NOW)).toBeNull();
  });
  it("the latest action wins whatever order the records arrive in", () => {
    const rows = [act("u", "unban", "2026-12-21T02:05:00Z"), act("u", "ban", "2026-12-21T02:00:00Z")];
    expect(liveRestriction(rows, "u", NOW)).toBeNull();
    expect(removedMembers(rows)).toEqual([]);
  });
  it("a later mute, timeout or unmute never lifts a removal", () => {
    const rows = [act("u", "ban", "2026-12-21T02:00:00Z"), act("u", "mute", "2026-12-21T02:01:00Z"), act("u", "unmute", "2026-12-21T02:02:00Z"), act("u", "timeout", "2026-12-21T02:03:00Z", "2026-12-21T02:04:00Z")];
    expect(liveRestriction(rows, "u", NOW)).toBe("removed");
    expect(removedMembers(rows).map((m) => m.id)).toEqual(["u"]);
    expect(liveRestriction([...rows, act("u", "unban", "2026-12-21T02:05:00Z")], "u", NOW)).toBeNull();
  });
  it("a removal names only that member", () => {
    const rows = [act("u", "ban", "2026-12-21T02:00:00Z")];
    expect(liveRestriction(rows, "other", NOW)).toBeNull();
    expect(liveRestriction(rows, null, NOW)).toBeNull();
    expect(removedMembers(rows).map((m) => m.id)).toEqual(["u"]);
  });
  it("a timeout ends by itself; a mute does not", () => {
    expect(liveRestriction([act("u", "timeout", "2026-12-21T02:00:00Z", "2026-12-21T02:05:00Z")], "u", NOW)).toBeNull();
    expect(liveRestriction([act("u", "timeout", "2026-12-21T02:08:00Z", "2026-12-21T02:13:00Z")], "u", NOW)).toBe("timeout");
    expect(liveRestriction([act("u", "mute", "2026-12-21T02:00:00Z")], "u", NOW)).toBe("muted");
  });
  it("every recorded action names the show and who acted", () => {
    const r = liveActionRow("show-1", "host-1", { id: "u", username: "kia" }, "ban");
    expect(r).toMatchObject({ stream_id: "show-1", by_user_id: "host-1", target_user_id: "u", action: "ban", expires_at: null });
    expect(liveActionRow("s", "h", { id: "u", username: "k" }, "timeout", 300, NOW).expires_at).toBe(new Date(NOW + 300_000).toISOString());
  });
});
