import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ active: true, allowed: false, user: "member", claim: null as any, invite: true, grant: null as any }));
vi.mock("@/server/betaToken.server", () => ({ readBetaClaim: async () => state.claim }));
vi.mock("@/lib/securityAccount.server", () => ({ requestReadClient: () => ({ auth: { getUser: async () => ({data: {user: {id: state.user}},error: null}) }, rpc: async (name: string) => ({data: name === "security_actor_active" ? state.active : state.allowed,error: null}) }) }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => ({ update: () => ({ eq: async () => ({error: null}) }), select: () => ({eq: () => ({maybeSingle: async () => ({data: {active: state.invite},error: null})})}), upsert: async (row: any) => {state.grant = row; state.allowed = true; return {error: null};} }) } }));
import { betaAccountAllowed } from "@/lib/betaAccess.server";
const request = () => new Request("https://test.invalid/api", {headers: {authorization: "Bearer fixture"}});
beforeEach(() => { state.active=true; state.allowed=false; state.user="member"; state.claim=null; state.invite=true; state.grant=null; });
describe("account-bound beta authorization", () => {
  it("refuses unapproved authenticated accounts", async () => { expect(await betaAccountAllowed(request())).toBe(false); expect(state.grant).toBeNull(); });
  it("refuses inactive accounts even with a signed admission", async () => {state.active=false;state.claim={via:"password",exp:2000000000};expect(await betaAccountAllowed(request())).toBe(false);expect(state.grant).toBeNull();});
  it("binds a verified admission only to the authenticated user and original expiry", async () => {state.claim={via:"password",exp:2000000000};expect(await betaAccountAllowed(request())).toBe(true);expect(state.grant.user_id).toBe("member");expect(state.grant.expires_at).toBe(new Date(2000000000000).toISOString());});
  it("refuses a revoked invite without granting access", async () => {state.invite=false;state.claim={via:"code",inviteId:"invite",exp:2000000000};expect(await betaAccountAllowed(request())).toBe(false);expect(state.grant).toBeNull();});
  it("retains database-authorized active staff access without an admission cookie", async () => {state.allowed=true;expect(await betaAccountAllowed(request())).toBe(true);expect(state.grant).toBeNull();});
});
