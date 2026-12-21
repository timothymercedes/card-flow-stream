import { describe, expect, it } from "vitest";
import { activePresence, applyPresenceChange, applyPresenceList, emptyPresence, PRESENCE_IDLE_MS, removePresence } from "@/lib/streamPresence";

const row = (id: string, stamp: string, name = id) => ({ user_id: id, username: name, avatar_url: null, last_seen_at: stamp });
const T = Date.parse("2026-12-21T02:00:00Z");

describe("watcher list", () => {
  it("keeps a watcher whose device clock is far behind ours", () => {
    // Stamp is 5 minutes "old" by our clock, but we only just heard it: still watching.
    const s = applyPresenceList(emptyPresence(), [row("a", "2026-12-21T01:55:00Z")], T);
    expect(activePresence(s, T + 60_000).map((r) => r.user_id)).toEqual(["a"]);
  });
  it("keeps a background-tab watcher who reports once a minute", () => {
    let s = applyPresenceList(emptyPresence(), [row("a", "2026-12-21T02:00:00Z")], T);
    s = applyPresenceChange(s, row("a", "2026-12-21T02:01:05Z"), T + 65_000);
    expect(activePresence(s, T + 125_000)).toHaveLength(1);
  });
  it("drops a watcher only after the full silence allowance", () => {
    const s = applyPresenceList(emptyPresence(), [row("a", "2026-12-21T02:00:00Z")], T);
    const same = applyPresenceList(s, [row("a", "2026-12-21T02:00:00Z")], T + 100_000);
    expect(activePresence(same, T + PRESENCE_IDLE_MS - 1)).toHaveLength(1);
    expect(activePresence(same, T + PRESENCE_IDLE_MS)).toHaveLength(0);
  });
  it("removes a watcher who left as soon as a complete read no longer has them", () => {
    const s = applyPresenceList(emptyPresence(), [row("a", "2026-12-21T02:00:00Z"), row("b", "2026-12-21T02:00:00Z")], T);
    expect(activePresence(applyPresenceList(s, [row("b", "2026-12-21T02:00:20Z")], T + 20_000), T + 20_000).map((r) => r.user_id)).toEqual(["b"]);
    expect(activePresence(removePresence(s, "a"), T).map((r) => r.user_id)).toEqual(["b"]);
  });
  it("ignores a leftover record from an earlier visit", () => {
    const s = applyPresenceList(emptyPresence(), [row("old", "2026-12-21T01:00:00Z")], T);
    expect(activePresence(s, T)).toHaveLength(0);
  });
  it("lists watchers in a steady order", () => {
    const s = applyPresenceList(emptyPresence(), [row("2", "2026-12-21T02:00:00Z", "zed"), row("1", "2026-12-21T02:00:00Z", "amy")], T);
    expect(activePresence(s, T).map((r) => r.username)).toEqual(["amy", "zed"]);
  });
});
