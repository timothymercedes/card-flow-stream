import { describe, expect, it } from "vitest";
import { bearerToken, staffPassesBeta, type StaffAccessDb } from "./betaStaffAccess.server";

type Suspension = { expires_at: string | null };
type World = {
  users: Record<string, { id: string; email_confirmed_at?: string | null; phone_confirmed_at?: string | null; is_anonymous?: boolean }>;
  roles: Record<string, string[]>;
  suspensions?: Record<string, Suspension[]>;
  deactivated?: string[];
  failTable?: string;
};
const NOW = Date.parse("2026-12-01T12:00:00Z");

function world(w: World) {
  const asked: string[] = [];
  const db: StaffAccessDb = {
    auth: { getUser: async (token) => (w.users[token] ? { data: { user: w.users[token] ?? null }, error: null } : { data: { user: null }, error: { message: "invalid" } }) },
    from: (table: string) => {
      let userId = ""; let wanted: string[] | null = null;
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => { if (col === "user_id") userId = String(v); return q; },
        in: (_col: string, v: string[]) => { wanted = v; return q; },
        then: (ok: (r: unknown) => unknown) => {
          asked.push(`${table}:${userId}`);
          if (w.failTable === table) return Promise.resolve({ data: null, error: { message: "down" } }).then(ok);
          if (table === "user_roles") {
            const all = w.roles[userId] ?? [];
            return Promise.resolve({ data: all.filter((r) => !wanted || wanted.includes(r)).map((role) => ({ role })), error: null }).then(ok);
          }
          if (table === "account_deactivations") return Promise.resolve({ data: (w.deactivated ?? []).includes(userId) ? [{ user_id: userId }] : [], error: null }).then(ok);
          return Promise.resolve({ data: w.suspensions?.[userId] ?? [], error: null }).then(ok);
        },
      };
      return q;
    },
  };
  return { db, asked };
}
const req = (headers: Record<string, string> = {}) => new Request("https://app.test/api/public/beta-status", { headers });
const confirmed = "2026-01-01T00:00:00Z";
const base: World = {
  users: {
    "tok-owner": { id: "u-owner", email_confirmed_at: confirmed }, "tok-admin": { id: "u-admin", email_confirmed_at: confirmed },
    "tok-mod": { id: "u-mod", email_confirmed_at: confirmed }, "tok-support": { id: "u-support", phone_confirmed_at: confirmed },
    "tok-member": { id: "u-member", email_confirmed_at: confirmed }, "tok-seller": { id: "u-seller", email_confirmed_at: confirmed },
    "tok-unconfirmed": { id: "u-unconfirmed" }, "tok-anon": { id: "u-anon", email_confirmed_at: confirmed, is_anonymous: true },
  },
  roles: { "u-owner": ["owner"], "u-admin": ["admin"], "u-mod": ["moderator"], "u-support": ["support"], "u-member": [], "u-seller": ["user"], "u-unconfirmed": ["admin"], "u-anon": ["admin"] },
};

describe("staff exemption from the private-beta screen", () => {
  it.each(["tok-owner", "tok-admin", "tok-mod", "tok-support"])("lets a verified %s through without an invite code", async (token) => {
    expect(await staffPassesBeta(req({ authorization: `Bearer ${token}` }), world(base).db, NOW)).toBe(true);
  });

  it.each(["tok-member", "tok-seller"])("keeps the beta screen for an ordinary signed-in account (%s)", async (token) => {
    expect(await staffPassesBeta(req({ authorization: `Bearer ${token}` }), world(base).db, NOW)).toBe(false);
  });

  it("ignores any role the browser claims for itself", async () => {
    const forged = req({ authorization: "Bearer tok-member", "x-role": "owner", "x-user-id": "u-owner", cookie: "role=owner; is_staff=true" });
    const forgedUrl = new Request("https://app.test/api/public/beta-status?role=owner&user_id=u-owner", { headers: { authorization: "Bearer tok-member" } });
    const { db, asked } = world(base);
    expect(await staffPassesBeta(forged, db, NOW)).toBe(false);
    expect(await staffPassesBeta(forgedUrl, db, NOW)).toBe(false);
    // Roles were looked up only for the account the auth server vouched for.
    expect(asked.every((a) => a.endsWith(":u-member"))).toBe(true);
  });

  it("refuses a missing, invalid or API-key token without touching the roles table", async () => {
    const { db, asked } = world(base);
    expect(await staffPassesBeta(req(), db, NOW)).toBe(false);
    expect(await staffPassesBeta(req({ authorization: "Bearer made-up" }), db, NOW)).toBe(false);
    expect(await staffPassesBeta(req({ authorization: "Bearer sb_publishable_abc" }), db, NOW)).toBe(false);
    expect(await staffPassesBeta(req({ authorization: "Basic tok-owner" }), db, NOW)).toBe(false);
    expect(asked).toEqual([]);
    expect(bearerToken(req({ authorization: "Bearer sb_secret_x" }))).toBeNull();
  });

  it("refuses staff whose sign-in is unconfirmed or anonymous", async () => {
    const { db } = world(base);
    expect(await staffPassesBeta(req({ authorization: "Bearer tok-unconfirmed" }), db, NOW)).toBe(false);
    expect(await staffPassesBeta(req({ authorization: "Bearer tok-anon" }), db, NOW)).toBe(false);
  });

  it("refuses suspended staff, and lets them back once the suspension has ended", async () => {
    const open = world({ ...base, suspensions: { "u-admin": [{ expires_at: null }] } }).db;
    const running = world({ ...base, suspensions: { "u-admin": [{ expires_at: "2026-12-02T00:00:00Z" }] } }).db;
    const over = world({ ...base, suspensions: { "u-admin": [{ expires_at: "2026-11-30T00:00:00Z" }] } }).db;
    const r = req({ authorization: "Bearer tok-admin" });
    expect(await staffPassesBeta(r, open, NOW)).toBe(false);
    expect(await staffPassesBeta(r, running, NOW)).toBe(false);
    expect(await staffPassesBeta(r, over, NOW)).toBe(true);
  });

  it.each(["tok-owner", "tok-admin", "tok-mod", "tok-support"])("refuses deactivated staff (%s) even with a valid sign-in", async (token) => {
    const ids = ["u-owner", "u-admin", "u-mod", "u-support"];
    expect(await staffPassesBeta(req({ authorization: `Bearer ${token}` }), world({ ...base, deactivated: ids }).db, NOW)).toBe(false);
  });

  it.each(["user_roles", "user_suspensions", "account_deactivations"])("says no when %s cannot be read", async (failTable) => {
    expect(await staffPassesBeta(req({ authorization: "Bearer tok-owner" }), world({ ...base, failTable }).db, NOW)).toBe(false);
  });
});
