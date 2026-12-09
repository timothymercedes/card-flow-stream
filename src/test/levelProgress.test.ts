import { describe, expect, it } from "vitest";
import { levelProgress, progressToNextLevel, xpForLevel } from "@/lib/progression";

describe("level card figures", () => {
  it("keeps the existing level rule and adds the XP still needed", () => {
    // Level 3 starts at 400 XP and level 4 at 900 XP.
    expect(xpForLevel(3)).toBe(400);
    expect(xpForLevel(4)).toBe(900);
    const p = levelProgress(550);
    expect(p.level).toBe(progressToNextLevel(550).level);
    expect(p).toMatchObject({ level: 3, current: 150, needed: 500, remaining: 350, pct: 30 });
  });
  it("a new member is level 1 with 100 XP to go", () => {
    expect(levelProgress(0)).toMatchObject({ level: 1, current: 0, remaining: 100, pct: 0 });
  });
  it("never shows a negative figure for a broken value", () => {
    expect(levelProgress(-50)).toMatchObject({ level: 1, remaining: 100, pct: 0 });
    expect(levelProgress(Number.NaN).remaining).toBe(100);
  });
});
