import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const caller = "11111111-1111-4111-8111-111111111111";
let active = true, roles: unknown[] = [{ role: "admin" }], requests = 0;
let authId = caller;
beforeEach(() => {
  active = true; roles = [{ role: "admin" }]; requests = 0; authId = caller;
  vi.stubGlobal("Deno", { env: { get: (key: string) => key === "SUPABASE_URL" ? "https://backend.invalid" : key === "SUPABASE_ANON_KEY" ? "fixture-public" : undefined } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, options: RequestInit) => {
    requests++;
    // Check booleans only; no credentials are printed or included in failure output.
    if (!new Headers(options.headers).has("Authorization")) throw new Error("Missing caller authorization.");
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: authId });
    if (url.endsWith("/rpc/security_actor_active")) return Response.json(active);
    if (url.includes("/user_roles?")) return Response.json(roles);
    throw new Error("Unexpected fixture request.");
  }));
});
afterEach(() => vi.unstubAllGlobals());
async function roleCheck() {
  // Runtime import avoids treating the retained runtime's Deno types as application types.
  const path = new URL("../../supabase/functions/_shared/auth.ts", import.meta.url).pathname;
  const module = await import(/* @vite-ignore */ path);
  return module.userHasAdminRole(caller, "fixture-session");
}
describe("retained function current-admin boundary", () => {
  it.each(["admin", "owner"])("allows current active %s using only caller-scoped requests", async (role) => {
    roles = [{ role }]; expect(await roleCheck()).toBe(true); expect(requests).toBe(3);
  });
  it("suspended administrators cannot even reach the privileged role query", async () => {
    active = false; expect(await roleCheck()).toBe(false); expect(requests).toBe(2);
  });
  it("demoted staff are denied using the same session", async () => {
    expect(await roleCheck()).toBe(true); roles = []; expect(await roleCheck()).toBe(false);
  });
  it("rejects user identity mismatch before privileged work", async () => {
    authId = "22222222-2222-4222-8222-222222222222";
    expect(await roleCheck()).toBe(false); expect(requests).toBe(1);
  });
  it("provider/auth failures deny rather than falling back to service credentials", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Fixture failure."); }));
    expect(await roleCheck()).toBe(false);
  });
  it("all retained administrative callers pass the authenticated token", () => {
    for (const file of ["generate-hype-post", "refresh-prices", "cf-calls"]) {
      const source = readFileSync(`supabase/functions/${file}/index.ts`, "utf8");
      expect(source.includes("userHasAdminRole(auth.userId, auth.token)")).toBe(true);
      expect(source.includes("userHasAdminRole(auth.userId)")).toBe(false);
    }
  });
});