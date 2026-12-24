import { beforeEach, describe, expect, it, vi } from "vitest";
// The gate's credential mark and the member's admission record are written together to save a trip.
// Either one failing must still refuse, and the database rule is asked only after both have succeeded.
const state = vi.hoisted(() => ({ configError: null as unknown, grantError: null as unknown, order: [] as string[], rpc: null as any }));
vi.mock("@/server/betaToken.server", () => ({ readBetaClaim: async () => ({ via: "password", exp: 4102444800 }) }));
vi.mock("@/lib/securityAccount.server", () => ({ requestReadClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "member" } }, error: null }) }, rpc: state.rpc }) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => ({
  update: () => ({ eq: async () => { state.order.push(`config:${table}`); return { error: state.configError }; } }),
  upsert: async () => { state.order.push(`grant:${table}`); return { error: state.grantError }; },
}) } }));
import { betaAccountAllowed } from "@/lib/betaAccess.server";
const run = () => betaAccountAllowed(new Request("https://test.invalid/api", { headers: { authorization: "Bearer mine" } }), { token: "mine", id: "member", anonymous: false });
beforeEach(() => {
  state.configError = null; state.grantError = null; state.order = [];
  state.rpc = vi.fn(async () => { state.order.push("rule"); return { data: true, error: null }; });
});
describe("beta gate writes", () => {
  it("writes both records, then asks the database rule last", async () => {
    expect(await run()).toBe(true);
    expect(state.order.slice().sort()).toEqual(["config:beta_runtime_config", "grant:beta_account_grants", "rule"]);
    expect(state.order.at(-1)).toBe("rule");
  });
  it("refuses without asking the rule when the credential mark cannot be written", async () => {
    state.configError = {};
    expect(await run()).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("refuses without asking the rule when the admission record cannot be written", async () => {
    state.grantError = {};
    expect(await run()).toBe(false);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("still refuses when the database rule says no", async () => {
    state.rpc = vi.fn(async () => ({ data: false, error: null }));
    expect(await run()).toBe(false);
  });
});
