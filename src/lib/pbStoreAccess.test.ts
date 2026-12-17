import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { canManagePbStore, createPbStoreProduct } from "./pbStore.functions";

const uid = "11111111-1111-1111-1111-111111111111";
function context(roles: string[], failed = false) {
  const from = vi.fn();
  const rpc = vi.fn(async (_fn: string, args: { _user_id: string; _role: string }) => ({
    data: roles.includes(args._role), error: failed ? new Error("Unavailable") : null,
  }));
  return { userId: uid, supabase: { rpc, from } };
}
const check = canManagePbStore as unknown as (input: { context: ReturnType<typeof context> }) => Promise<{ allowed: boolean }>;
const post = createPbStoreProduct as unknown as (input: { context: ReturnType<typeof context>; data: unknown }) => Promise<unknown>;

describe("PB Store posting authority", () => {
  it.each(["admin", "owner"])("allows active %s", async role => {
    const caller = context([role]);
    expect(await check({ context: caller })).toEqual({ allowed: true });
    expect(caller.supabase.rpc).toHaveBeenCalledWith("has_role", { _user_id: uid, _role: role });
  });
  it.each(["user", "seller", "moderator", "support"])("rejects %s posting before an insert", async role => {
    const caller = context([role]);
    expect(await check({ context: caller })).toEqual({ allowed: false });
    await expect(post({ context: caller, data: {} })).rejects.toThrow("Only active admins and owners");
    expect(caller.supabase.from).not.toHaveBeenCalled();
  });
  it("fails closed when current role verification fails", async () => {
    expect(await check({ context: context(["owner"], true) })).toEqual({ allowed: false });
  });
});