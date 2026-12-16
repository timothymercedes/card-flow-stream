import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ privateRead: vi.fn(), update: vi.fn(), audit: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const q: any = { middleware: () => q, inputValidator: () => q, handler: (handler: any) => handler }; return q; } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  state.privateRead(table);
  const q: any = { select: () => q, eq: () => q, in: () => q, ilike: () => q, gte: () => q, order: () => q, limit: () => q,
    update: (patch: any) => { state.update(patch); return q; }, insert: () => state.audit(),
    maybeSingle: async () => ({ data: { id: "content", user_id: "member", username: "member", visibility: "public" }, error: null }),
    then: (resolve: any, reject: any) => Promise.resolve({ data: [], error: null }).then(resolve, reject) };
  return q;
} } }));
import { listRetainedContent, actOnRetainedContent } from "@/lib/retainedContent.functions";
import { getPickupStaffFn, getPickupOwnerFinanceFn, decidePickupCaseFn, reviewPickupSuspensionFn, setPickupSettingsFn, recordFundOutflowFn } from "@/lib/pickupCenter.functions";
import { listAdminContentArchive } from "@/lib/contentArchiveAdmin.functions";
import { getCardPriceHistory } from "@/lib/catalogReads.functions";
function context(role: string, unlocked = true, active = true) {
  const db: any = { rpc: async (name: string, args?: any) => ({ data: name === "security_actor_active" ? active : name === "staff_code_unlocked" ? unlocked : name === "has_role" ? args._role === role : false, error: null }), from: () => {
    const q: any = { select: () => q, eq: () => q, in: (key: string, values: string[]) => { q.roles = key === "role" && values.includes(role); return q; }, roles: true,
      maybeSingle: async () => ({ data: { id: "card", name: "Card" }, error: null }),
      then: (resolve: any, reject: any) => Promise.resolve({ data: q.roles ? [{ role }] : [], error: null }).then(resolve, reject) };
    return q;
  } };
  return { supabase: db, userId: "staff" };
}
const remove = { kind: "post", id: "content", action: "remove", reason: "Authorized review" };
beforeEach(() => { vi.clearAllMocks(); state.audit.mockResolvedValue({ error: null }); });
describe("retained archive follows staff safeguards", () => {
  it.each(["moderator", "member"])("refuses %s before private reads or writes", async role => {
    await expect((listRetainedContent as any)({ data: { username: "member", reason: "Review" }, context: context(role) })).rejects.toThrow("forbidden");
    await expect((actOnRetainedContent as any)({ data: remove, context: context(role) })).rejects.toThrow("forbidden");
    expect(state.privateRead).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
  });
  it("refuses locked or inactive administrators before archive reads", async () => {
    for (const ctx of [context("admin", false), context("admin", true, false)]) await expect((listRetainedContent as any)({ data: { username: "member", reason: "Review" }, context: ctx })).rejects.toThrow();
    expect(state.privateRead).not.toHaveBeenCalled();
  });
  it("protects the main archive reader with the same code gate", async () => {
    await expect((listAdminContentArchive as any)({ data: { folder: "removed_posts", reason: "Review", page: 0, sort: "newest" }, context: context("owner", false) })).rejects.toThrow("authorization code");
    expect(state.privateRead).not.toHaveBeenCalled();
  });
  it("keeps private restore Owner-only even for unlocked admins", async () => {
    await expect((actOnRetainedContent as any)({ data: { ...remove, action: "restore_private" }, context: context("admin") })).rejects.toThrow("Owner");
    expect(state.update).not.toHaveBeenCalled();
  });
  it("allows an unlocked Owner to restore only privately", async () => {
    await expect((actOnRetainedContent as any)({ data: { ...remove, action: "restore_private" }, context: context("owner") })).resolves.toEqual({ ok: true });
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ visibility: "private", deleted_at: null }));
    expect(state.audit).toHaveBeenCalledTimes(1);
  });
  it("does not report success when required audit persistence fails", async () => {
    state.audit.mockResolvedValue({ error: { code: "TEST_FAILURE" } });
    await expect((actOnRetainedContent as any)({ data: remove, context: context("admin") })).rejects.toThrow("recorded");
  });
});
describe("card price history uses its actual admin-only audience", () => {
  it.each(["moderator", "member"])("refuses %s without privileged lookup", async role => {
    expect(await (getCardPriceHistory as any)({ data: { vaultCardId: "card" }, context: context(role) })).toEqual({ direct: [], fallback: [] });
    expect(state.privateRead).not.toHaveBeenCalled();
  });
  it("requires the personal code from an active administrator", async () => {
    await expect((getCardPriceHistory as any)({ data: { vaultCardId: "card" }, context: context("admin", false) })).rejects.toThrow("authorization code");
    expect(state.privateRead).not.toHaveBeenCalled();
  });
  it("allows only bounded price fields for an unlocked admin's readable card", async () => {
    expect(await (getCardPriceHistory as any)({ data: { vaultCardId: "card" }, context: context("admin") })).toEqual({ direct: [], fallback: [] });
    expect(state.privateRead).toHaveBeenCalledWith("card_price_history");
  });
});

describe("Pickup staff and finance session gates", () => {
  it.each([getPickupStaffFn, getPickupOwnerFinanceFn, decidePickupCaseFn, reviewPickupSuspensionFn, setPickupSettingsFn, recordFundOutflowFn])("refuses a locked Owner before service-role access", async (fn) => {
    await expect((fn as any)({ data: {}, context: context("owner", false) })).rejects.toThrow("authorization code");
    expect(state.privateRead).not.toHaveBeenCalled();
  });
  it("refuses an inactive Owner before a finance read", async () => {
    await expect((getPickupOwnerFinanceFn as any)({ data: {}, context: context("owner", true, false) })).rejects.toThrow("forbidden");
    expect(state.privateRead).not.toHaveBeenCalled();
  });
});
