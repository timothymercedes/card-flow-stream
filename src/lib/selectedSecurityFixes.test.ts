import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type MemoryDb } from "@/test/helpers/memoryDb";
import { ttsVoiceUrl } from "../../supabase/functions/_shared/ttsInput";

const state = vi.hoisted(() => ({ db: null as MemoryDb | null }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
  return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return state.db; } }));
import { clearBuyerRestrictionFn } from "./buyer-risk.functions";

type ClearHandler = (input: { data: { restrictionId: string }; context: { userId: string } }) => Promise<{ ok: boolean }>;
const clearRestriction = clearBuyerRestrictionFn as unknown as ClearHandler;

beforeEach(() => {
  state.db = memoryDb({
    user_roles: [{ user_id: "admin", role: "admin" }, { user_id: "owner", role: "owner" }],
    buyer_restrictions: [
      { id: "own", user_id: "admin", active: true },
      { id: "owner-own", user_id: "owner", active: true },
      { id: "other", user_id: "buyer", active: true },
    ],
  });
});

describe("selected restriction security fix", () => {
  it.each(["admin", "owner"])("%s cannot clear their own restriction", async (userId) => {
    const id = userId === "admin" ? "own" : "owner-own";
    const before = state.db?.snapshot("buyer_restrictions");
    await expect(clearRestriction({ data: { restrictionId: id }, context: { userId } })).rejects.toThrow("Another administrator");
    expect(state.db?.snapshot("buyer_restrictions")).toBe(before);
    expect(state.db?.writes.filter((write) => write.rows > 0)).toEqual([]);
  });

  it("allows an authorized admin to clear another buyer's restriction", async () => {
    expect(await clearRestriction({ data: { restrictionId: "other" }, context: { userId: "admin" } })).toEqual({ ok: true });
    expect(state.db?.tables["buyer_restrictions"]?.find((row) => row["id"] === "other")).toMatchObject({ active: false, cleared_by: "admin" });
    expect(state.db?.tables["buyer_restrictions"]?.find((row) => row["id"] === "own")?.["active"]).toBe(true);
  });

  it("refuses a non-staff caller without changing any restriction", async () => {
    await expect(clearRestriction({ data: { restrictionId: "other" }, context: { userId: "buyer" } })).rejects.toThrow("forbidden");
    expect(state.db?.writes).toEqual([]);
  });

  it("does not report success for a missing restriction", async () => {
    await expect(clearRestriction({ data: { restrictionId: "missing" }, context: { userId: "admin" } })).rejects.toThrow("could not be cleared");
    expect(state.db?.writes.filter((write) => write.rows > 0)).toEqual([]);
  });
});

describe("selected narration path security fix", () => {
  it("preserves the default voice and fixed narration endpoint", () => {
    expect(ttsVoiceUrl("JBFqnCBsd6RMkjVDRZzb")).toBe("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128");
  });

  it.each(["../../voices/add", "%2e%2e%2fvoices", "voice?path=other", "voice#fragment", "https://evil.test", "voice\\other", {}, null, "", "a".repeat(129)])("rejects invalid provider path input: %j", (input) => {
    expect(ttsVoiceUrl(input)).toBeNull();
  });
});
describe("OBS status ownership", () => {
  it("accepts only inputs the provider says this user created", async () => {
    const { providerInputBelongsTo } = await import("../../supabase/functions/_shared/obsStatus");
    expect(providerInputBelongsTo({ uid: "a", meta: { pullbid_user_id: "seller-1" } }, "seller-1")).toBe(true);
    expect(providerInputBelongsTo({ uid: "a", meta: { pullbid_user_id: "seller-2" } }, "seller-1")).toBe(false);
    expect(providerInputBelongsTo({ uid: "a", meta: {} }, "seller-1")).toBe(false);
    expect(providerInputBelongsTo({ uid: "a" }, "seller-1")).toBe(false);
    expect(providerInputBelongsTo(null, "seller-1")).toBe(false);
    expect(providerInputBelongsTo({ meta: { pullbid_user_id: "" } }, "")).toBe(false);
  });
});

describe("applied database rules match the rehearsed candidate", () => {
  it("migration 0134 runs exactly the statements rehearsed on the throwaway database", async () => {
    const { readFileSync } = await import("node:fs");
    const statements = (path: string) => readFileSync(path, "utf8").split("\n").map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--")).join("\n");
    const applied = statements("drizzle/migrations/0134_seller_approval_and_owner_only_reward_pricing_rules.sql");
    expect(applied).toBe(statements("release-candidates/security-selected/apply.sql"));
    expect(applied).toContain("Seller approval is required before listing items for sale");
    expect(applied).not.toMatch(/has_role\(auth\.uid\(\), 'admin'\)/);
  });

  it("migration 0135 runs exactly the statements rehearsed for sale shows, rewards and boost settings", async () => {
    const { readFileSync } = await import("node:fs");
    const statements = (path: string) => readFileSync(path, "utf8").split("\n").map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--")).join("\n");
    const applied = statements("drizzle/migrations/0135_sale_show_seller_approval_and_owner_only_reward_boost_rules.sql");
    expect(applied).toBe(statements("release-candidates/security-similar/apply.sql"));
    expect(applied).toContain("Seller approval is required before starting a sale show");
    expect(applied).toContain("NEW.mode = 'show_off' AND NEW.stream_type = 'show_off'");
    expect(applied).not.toMatch(/has_role\(auth\.uid\(\), 'admin'\)/);
  });
});
