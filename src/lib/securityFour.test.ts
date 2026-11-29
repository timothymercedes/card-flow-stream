import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const file = readdirSync("drizzle/migrations").find((f) => f.endsWith("_security_0078_reward_trust.sql"))!;
const sql = readFileSync(`drizzle/migrations/${file}`, "utf8");
const src = (p: string) => readFileSync(p, "utf8");

describe("0078 reward / arena XP / sold-card controls", () => {
  it("is the applied copy of the isolated-tested migration", () => {
    expect(file).toBeTruthy();
    expect(src("scripts/security/0078/0078_reward_trust.sql").trim()).toBe(sql.replace(/^--> statement-breakpoint\n?/gm, "").trim());
  });
  it("removes client update rights on sale state and ownership columns", () => {
    expect(sql).toContain("REVOKE UPDATE ON public.vault_cards FROM PUBLIC, anon, authenticated;");
    const granted = sql.slice(sql.indexOf("GRANT UPDATE ("), sql.indexOf(") ON public.vault_cards TO authenticated"));
    for (const col of ["is_sold", "status", "sold_at", "sold_stream_id", "user_id", "is_demo", "listed_listing_id"]) {
      expect(granted).not.toMatch(new RegExp(`\\b${col}\\b`));
    }
    expect(granted).toMatch(/\bvisibility\b/);
  });
  it("redeems only server-verified ready rewards, once, through the trusted wrapper", () => {
    expect(sql).toContain("RAISE EXCEPTION 'Rewards can only be claimed through verified reward paths'");
    expect(sql).toContain("AND status IN ('ready_to_claim', 'unlocked')");
    expect(sql).toContain("RAISE EXCEPTION 'Reward has not been earned'");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.claim_reward_for(uuid,text,text,text) FROM PUBLIC, anon, authenticated;");
  });
  it("closes self-award XP and achievement entry points", () => {
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.unlock_achievement(uuid,text) FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("REVOKE INSERT, UPDATE ON public.arena_companions, public.reward_claims, public.user_rewards FROM PUBLIC, anon, authenticated;");
  });
  it("has no caller-chosen companion XP endpoint and reserves mission claims before paying", () => {
    const arena = src("src/lib/arena.functions.ts");
    expect(arena).not.toContain("awardCompanionXp");
    const mission = arena.slice(arena.indexOf("export const claimMission"), arena.indexOf("export const getLeaderboards"));
    expect(mission.indexOf('from("arena_mission_claims")\n      .insert')).toBeLessThan(mission.indexOf("creditWinner"));
    expect(src("src/lib/progression.ts")).not.toContain('"award_xp"');
  });
  it("re-verifies computed rewards before marking them ready", () => {
    const rewards = src("src/lib/rewards.functions.ts");
    const claim = rewards.slice(rewards.indexOf("export const claimReward"));
    expect(claim.indexOf("computeCollectionBooks")).toBeLessThan(claim.indexOf("record_reward_progress_for"));
    expect(claim.indexOf("record_reward_progress_for")).toBeLessThan(claim.indexOf("claim_reward_for"));
  });
  it("keeps unpublished catalog reads behind caller RLS", () => {
    expect(existsSync("src/lib/bazaarComingSoon.functions.ts")).toBe(false);
    const preview = src("src/lib/bazaarPreview.functions.ts");
    expect(preview).not.toContain("supabaseAdmin");
    expect(preview).toContain("is_bazaar_admin");
  });
});
