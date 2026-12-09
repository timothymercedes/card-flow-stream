import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { badgeLabel, summarizeArenaHistory, type ArenaBattleRow } from "./arenaRetired";
import { moreMenuGroups } from "./navConfig";

const row = (o: Partial<ArenaBattleRow>): ArenaBattleRow => ({ id: "b", challenger_id: "me", challenger_companion_id: "mine", winner_companion_id: null, battle_type: "pve", status: "completed", created_at: "2026-11-01T00:00:00Z", ...o });

describe("PullBid Arena is retired", () => {
  it("is no longer offered in the More menu for anyone", () => {
    for (const isSeller of [true, false]) {
      const items = moreMenuGroups({ signedIn: true, username: "ann", isSeller }).flatMap((g) => g.items);
      expect(items.some((i) => i.to.startsWith("/arena") || /arena/i.test(i.label))).toBe(false);
    }
  });
  it("has no battle, challenge, claim or shop entry points left in the app", () => {
    for (const file of ["src/lib/arena.functions.ts", "src/lib/arenaFighter.functions.ts", "src/components/arena/ArenaBattleStage.tsx"]) expect(existsSync(file)).toBe(false);
  });
  it("keeps each member's history readable: wins and losses from their own finished battles", () => {
    const rows = [
      row({ id: "1", winner_companion_id: "mine" }),
      row({ id: "2", winner_companion_id: "theirs", created_at: "2026-11-03T00:00:00Z" }),
      row({ id: "3", challenger_id: "other", challenger_companion_id: "theirs", winner_companion_id: "mine2", created_at: "2026-11-02T00:00:00Z" }),
      row({ id: "4", status: "pending" }),
    ];
    expect(summarizeArenaHistory(rows, "me")).toEqual({ battles: 3, wins: 2, losses: 1, firstAt: "2026-11-01T00:00:00Z", lastAt: "2026-11-03T00:00:00Z" });
    expect(summarizeArenaHistory([], "me")).toEqual({ battles: 0, wins: 0, losses: 0, firstAt: null, lastAt: null });
  });
  it("names earned badges in plain words", () => {
    expect(badgeLabel("first_win")).toBe("First win");
  });
});
