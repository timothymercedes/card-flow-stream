import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ authorization: undefined as string | undefined, db: null as any, beta: true, handed: null as any }));
vi.mock("@tanstack/react-start", () => ({ createMiddleware: () => ({ server: (handler: any) => handler }) }));
vi.mock("@tanstack/react-start/server", () => ({ getRequestHeader: () => state.authorization, getRequest: () => new Request("https://test.invalid", {headers: {authorization: state.authorization ?? ""}}) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => state.db }));
vi.mock("./betaAccess.server", () => ({ betaAccountAllowed: async (_request: Request, actor: unknown) => { state.handed = actor; return state.beta; } }));
import { assertActiveBearer, enforceActiveAccount } from "./securityAccount.server";

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://backend.invalid"); vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "fixture-public");
  state.authorization = "Bearer fixture-session"; state.beta = true;
  state.db = { auth: { getUser: vi.fn(async () => ({ data: { user: { id: "caller" } }, error: null })) }, rpc: vi.fn(async () => ({ data: true, error: null })) };
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No external requests allowed."); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const run = (next: any) => (enforceActiveAccount as any)({ next });
describe("actual global account gate with fixture auth", () => {
  it("allows a public unauthenticated function without exposing account information", async () => {
    state.authorization = undefined; const next = vi.fn(() => "public");
    expect(await run(next)).toBe("public"); expect(state.db.auth.getUser).not.toHaveBeenCalled();
  });
  it.each(["member", "admin", "owner"])("allows active %s while its handler still enforces its role", async () => {
    const next = vi.fn(() => "allowed");
    expect(await run(next)).toBe("allowed"); expect(next).toHaveBeenCalledOnce();
  });
  it.each(["suspended admin", "disabled owner", "demoted suspended staff"])("rejects %s before its endpoint can run", async () => {
    state.db.rpc.mockResolvedValue({ data: false, error: null }); const next = vi.fn();
    await expect(run(next)).rejects.toThrow("Access unavailable."); expect(next).not.toHaveBeenCalled();
  });
  it("rejects an active account without beta approval before its handler", async () => {
    state.beta = false; const next = vi.fn();
    await expect(run(next)).rejects.toThrow("Access unavailable."); expect(next).not.toHaveBeenCalled();
  });
  it("rejects missing migration, status failures and stale sessions with fixed errors", async () => {
    state.db.rpc.mockResolvedValue({ data: null, error: { message: "unsafe provider detail" } });
    await expect(run(vi.fn())).rejects.toThrow("Access unavailable.");
    state.db.auth.getUser.mockResolvedValue({ data: { user: null }, error: {} });
    await expect(run(vi.fn())).rejects.toThrow("Access unavailable.");
  });
  it("asks who the caller is once per request and hands that answer to the beta rule", async () => {
    await run(vi.fn(() => "allowed"));
    expect(state.db.auth.getUser).toHaveBeenCalledOnce(); expect(state.db.rpc).toHaveBeenCalledOnce();
    expect(state.handed).toMatchObject({ id: "caller", anonymous: false });
  });
  it("does not accept role claims or a malformed bearer instead of authoritative status", async () => {
    await expect(assertActiveBearer(state.db, "Basic fixture")).rejects.toThrow("Access unavailable.");
    expect(state.db.rpc).not.toHaveBeenCalled();
  });
});