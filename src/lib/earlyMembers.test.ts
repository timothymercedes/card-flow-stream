import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EARLY_TIERS, earlyLabel, earlyTier } from "./earlyMembers";

describe("Early Member Collection", () => {
  it("classifies members #1-50, #51-100, #101-200, #201-500 and #501-1,000", () => {
    expect([1, 50, 51, 100, 101, 200, 201, 500, 501, 1000].map(earlyTier)).toEqual(["original_50", "original_50", "pioneer_100", "pioneer_100", "elite_200", "elite_200", "first_500", "first_500", "first_1000", "first_1000"]);
  });
  it("gives no badge outside the first 1,000", () => {
    expect([0, -3, 1001, 2.5].map(earlyTier)).toEqual([null, null, null, null]);
  });
  it("names each badge with its permanent number and its emblem", () => {
    expect(earlyLabel({ memberNo: 27, tier: "original_50" })).toBe("Original 50 · #27");
    expect(Object.values(EARLY_TIERS).map((t) => t.emblem)).toEqual(["Purple diamond", "Gold crown", "Platinum shield", "Bronze award", "Silver star"]);
  });
  it("matches the database classifications exactly", () => {
    const sql = readFileSync("release-candidates/early-members/schema.sql", "utf8");
    for (const [tier, t] of Object.entries(EARLY_TIERS)) expect(sql).toContain(`WHEN _no BETWEEN ${t.from} AND ${t.to} THEN '${tier}'`);
  });
  it("has no screen or server path that awards a badge: the app only reads badges and asks for the member's own place", () => {
    const app = ["src/lib/earlyMembers.ts", "src/lib/earlyMembers.server.ts", "src/lib/earlyMembers.functions.ts", "src/components/EarlyMemberMark.tsx", "src/components/admin/EarlyMemberDirectory.tsx"].map((f) => readFileSync(f, "utf8")).join("\n");
    expect(app).not.toMatch(/early_member_(assign|open|exclude|revoke)/);
    expect(app).not.toMatch(/from\("early_members"\)\.(insert|update|upsert|delete)/);
    const server = readFileSync("src/lib/earlyMembers.server.ts", "utf8"), fns = readFileSync("src/lib/earlyMembers.functions.ts", "utf8");
    expect(server.indexOf("isOwner(actor)")).toBeGreaterThan(-1);
    expect(server.indexOf("isOwner(actor)")).toBeLessThan(server.indexOf('db.from("early_members")'));
    expect(fns).toMatch(/assertStaffCodeUnlocked\(context\.supabase\); return earlyMemberDirectory\(/);
  });
});
