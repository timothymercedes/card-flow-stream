import { beforeEach, describe, expect, it, vi } from "vitest";
// The every-request gate hands its verified sign-in to the beta rule so the same questions are not
// asked twice. These prove the hand-off can only be used for the request's own token.
const state = vi.hoisted(() => ({ getUser: null as any, rpc: null as any }));
vi.mock("@/server/betaToken.server", () => ({ readBetaClaim: async () => null }));
vi.mock("@/lib/securityAccount.server", () => ({ requestReadClient: () => ({ auth: { getUser: state.getUser }, rpc: state.rpc }) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) } }));
import { betaAccountAllowed } from "@/lib/betaAccess.server";
const request = () => new Request("https://test.invalid/api", { headers: { authorization: "Bearer mine" } });
const asked = () => state.rpc.mock.calls.map((c: any[]) => c[0]);
beforeEach(() => {
  state.getUser = vi.fn(async () => ({ data: { user: { id: "member" } }, error: null }));
  state.rpc = vi.fn(async () => ({ data: true, error: null }));
});
describe("verified sign-in handed to the beta rule", () => {
  it("does not ask again for the same token, and still asks the beta rule", async () => {
    expect(await betaAccountAllowed(request(), { token: "mine", id: "member", anonymous: false })).toBe(true);
    expect(state.getUser).not.toHaveBeenCalled();
    expect(asked()).toEqual(["security_beta_actor_allowed"]);
  });
  it("ignores a hand-off made for another token and checks this one itself", async () => {
    state.getUser = vi.fn(async () => ({ data: { user: null }, error: {} }));
    expect(await betaAccountAllowed(request(), { token: "someone-else", id: "member", anonymous: false })).toBe(false);
    expect(state.getUser).toHaveBeenCalledWith("mine");
    expect(asked()).not.toContain("security_beta_actor_allowed");
  });
  it("refuses an anonymous sign-in even when handed over as verified", async () => {
    expect(await betaAccountAllowed(request(), { token: "mine", id: "guest", anonymous: true })).toBe(false);
    expect(asked()).toEqual([]);
  });
  it("without a hand-off, refuses a suspended account before any grant or beta answer", async () => {
    state.rpc = vi.fn(async (name: string) => ({ data: name !== "security_actor_active", error: null }));
    expect(await betaAccountAllowed(request())).toBe(false);
    expect(asked()).toEqual(["security_actor_active"]);
  });
});
