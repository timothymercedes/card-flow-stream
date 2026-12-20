import { describe, expect, it } from "vitest";
import { mergeLiveTeamMessages } from "./liveTeamMessages";

describe("unified private team history", () => {
  const current = [{ id: "same-id", content: "New team message", created_at: "2026-12-20T22:54:00Z" }];
  const legacy = [{ id: "same-id", content: "Existing moderator message", created_at: "2026-12-20T22:00:00Z" }];

  it("preserves both histories in chronological order without changing records", () => {
    const merged = mergeLiveTeamMessages(true, current, legacy);
    expect(merged.map((message) => message.content)).toEqual(["Existing moderator message", "New team message"]);
    expect(merged.map((message) => message.id)).toEqual(["legacy-mod:same-id", "same-id"]);
    expect(legacy[0]?.id).toBe("same-id");
    expect(current[0]?.id).toBe("same-id");
  });

  it("clears both private histories when team access is removed", () => {
    expect(mergeLiveTeamMessages(false, current, legacy)).toEqual([]);
  });

  it("marks old messages read-only so current message actions cannot change another table", () => {
    expect(mergeLiveTeamMessages(true, [], legacy)[0]).toMatchObject({ legacyMod: true, audience: "host_mods" });
    expect(mergeLiveTeamMessages(true, current, [])[0]).not.toHaveProperty("legacyMod");
  });
});