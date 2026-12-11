import { describe, expect, it, vi } from "vitest";
import { DEACTIVATION_TEXT, identityCheckKind, knownBlockers, recentSignIn } from "./accountDeactivation";
import { confirmIdentity, deactivateAccount, reactivateAccount, readDeactivation, type DeactivationDeps } from "./accountDeactivation.server";

const NOW = Date.parse("2026-12-11T15:00:00Z");
type Opts = { providers?: string[]; lastSignIn?: string | null; row?: unknown; rowError?: { code: string }; blockers?: unknown; rpc?: Record<string, { data?: unknown; error?: { code: string; message?: string } }>; passwordOk?: boolean };
function setup(o: Opts = {}) {
  const rpc = vi.fn(async (name: string, _args: unknown) => (name === "account_deactivation_blockers" ? { data: o.blockers ?? [], error: null } : { data: null, error: null, ...(o.rpc?.[name] ?? { data: { ok: true } }) }));
  const checkPassword = vi.fn(async () => o.passwordOk ?? true);
  const admin = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "m@example.com", app_metadata: { providers: o.providers ?? ["email"] }, last_sign_in_at: o.lastSignIn ?? null } }, error: null }) } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.row ?? null, error: o.rowError ?? null }) }) }) }),
    rpc,
  };
  const deps: DeactivationDeps = { admin, checkPassword, now: () => NOW };
  return { deps, rpc, checkPassword };
}

describe("account deactivation: identity confirmation", () => {
  it("asks for the password when the account has one, otherwise for a sign-in in the last ten minutes", () => {
    expect(identityCheckKind(["email", "google"])).toBe("password");
    expect(identityCheckKind(["google"])).toBe("recent_sign_in");
    expect(recentSignIn("2026-12-11T14:50:00Z", NOW)).toBe(true);
    expect(recentSignIn("2026-12-11T14:49:59Z", NOW)).toBe(false);
    expect(recentSignIn("2026-12-11T15:00:01Z", NOW)).toBe(false);
    expect(recentSignIn(null, NOW)).toBe(false);
  });
  it("refuses a missing or wrong password and never runs the database step", async () => {
    const wrong = setup({ passwordOk: false });
    expect(await deactivateAccount(wrong.deps, "u1", "nope", undefined)).toEqual({ ok: false, error: DEACTIVATION_TEXT.wrongPassword });
    expect(await reactivateAccount(wrong.deps, "u1", undefined)).toEqual({ ok: false, error: DEACTIVATION_TEXT.wrongPassword });
    expect(wrong.rpc).not.toHaveBeenCalled();
  });
  it("refuses a Google-only member whose sign-in is older than ten minutes, both ways", async () => {
    const old = setup({ providers: ["google"], lastSignIn: "2026-12-11T14:00:00Z" });
    expect(await confirmIdentity(old.deps, "u1", undefined)).toBe(DEACTIVATION_TEXT.signInAgain);
    expect((await reactivateAccount(old.deps, "u1", undefined)).ok).toBe(false);
    expect(old.rpc).not.toHaveBeenCalled();
    const fresh = setup({ providers: ["google"], lastSignIn: "2026-12-11T14:55:00Z" });
    expect(await confirmIdentity(fresh.deps, "u1", undefined)).toBeNull();
    expect(fresh.checkPassword).not.toHaveBeenCalled();
  });
});

describe("account deactivation: steps", () => {
  it("deactivates only the signed-in member, with the reason trimmed", async () => {
    const s = setup();
    expect(await deactivateAccount(s.deps, "u1", "pw", "  break ")).toEqual({ ok: true, listingsKeptHidden: false });
    expect(s.rpc).toHaveBeenCalledWith("account_deactivate", { _user: "u1", _reason: "break" });
  });
  it("reports what must be finished first and shows only reasons it knows", async () => {
    const s = setup({ rpc: { account_deactivate: { data: { ok: false, blockers: ["orders_to_ship", "something_else", "live_show"] } } } });
    expect(await deactivateAccount(s.deps, "u1", "pw", undefined)).toEqual({ ok: false, error: DEACTIVATION_TEXT.blocked, blockers: ["live_show", "orders_to_ship"] });
    expect(knownBlockers("x")).toEqual([]);
  });
  it("tells a returning member when items stay hidden because a limit applies", async () => {
    const s = setup({ rpc: { account_reactivate: { data: { ok: true, listings_kept_hidden: true } } } });
    expect(await reactivateAccount(s.deps, "u1", "pw")).toEqual({ ok: true, listingsKeptHidden: true });
  });
  it("says not available, never success, while the database steps are not installed or switched off", async () => {
    for (const code of ["PGRST202", "42883", "42501"]) {
      const s = setup({ rpc: { account_deactivate: { error: { code } } } });
      expect(await deactivateAccount(s.deps, "u1", "pw", undefined)).toEqual({ ok: false, error: DEACTIVATION_TEXT.unavailable });
    }
    expect(await readDeactivation(setup({ rowError: { code: "PGRST205" } }).deps, "u1")).toEqual({ installed: false });
  });
  it("reads the member's state with the confirmation they will be asked for", async () => {
    const s = setup({ row: { deactivated_at: "2026-12-10T00:00:00Z" }, blockers: ["leading_bid"], providers: ["google"] });
    expect(await readDeactivation(s.deps, "u1")).toEqual({ installed: true, deactivated: true, since: "2026-12-10T00:00:00Z", blockers: ["leading_bid"], confirm: "recent_sign_in" });
  });
});

describe("account deactivation: wording", () => {
  it("has all seven languages for every sentence the server can answer with", async () => {
    const { DISCOVERY_TEXT } = await import("./discoveryText");
    const { DEACTIVATION_BLOCKERS } = await import("./accountDeactivation");
    for (const sentence of [...Object.values(DEACTIVATION_TEXT), ...Object.values(DEACTIVATION_BLOCKERS)]) {
      expect((DISCOVERY_TEXT as Record<string, readonly string[]>)[sentence], sentence).toHaveLength(6);
    }
  });
});
