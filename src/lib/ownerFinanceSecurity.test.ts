import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
// The confirmed-Owner order read uses the server client (members hold no direct read of address columns).
const server: { db: unknown } = { db: null };
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return server.db; } }));
import { getOrdersAuditFn } from "./owner-finance.functions";
const handler = getOrdersAuditFn as unknown as (input: unknown) => Promise<{ rows: unknown[] }>;
function fixture(owner = true, active = true, code = true) {
  const bounds: Record<string, unknown> = {};
  const db = {
    rpc: async (name: string) => ({ data: name === 'staff_code_unlocked' ? code : active, error: null }),
    from: (table: string) => {
      const q: any = {
        select: () => q, eq: () => q,
        order: () => q,
        limit: (n: number) => { bounds['limit'] = n; return q; },
        gte: (_: string, value: string) => { bounds['since'] = value; return q; },
        lt: (_: string, value: string) => { bounds['until'] = value; return q; },
        or: (value: string) => { bounds['filter'] = value; return q; },
        then: (resolve: any) => Promise.resolve({ data: table === 'user_roles' ? (owner ? [{ role: 'owner' }] : [{ role: 'admin' }]) : [], error: null }).then(resolve),
      }; return q;
    },
  }; server.db = db; return { db, bounds };
}
describe("owner audit handler — mocks only", () => {
  it("denies unrelated/admin callers and disabled owners", async () => {
    const unrelated = fixture(false), disabled = fixture(true, false);
    await expect(handler({ data: {}, context: { userId: "viewer", supabase: unrelated.db } })).rejects.toThrow();
    await expect(handler({ data: {}, context: { userId: "owner", supabase: disabled.db } })).rejects.toThrow();
    expect(unrelated.bounds).toEqual({}); expect(disabled.bounds).toEqual({});
  });
  it("refuses the Owner's order read until the personal staff code is unlocked", async () => {
    const locked = fixture(true, true, false);
    await expect(handler({ data: {}, context: { userId: "owner", supabase: locked.db } })).rejects.toThrow(/staff authorization code/);
    expect(locked.bounds).toEqual({});
  });
  it("keeps valid owner results bounded and uses a literal filter", async () => {
    const f = fixture();
    expect(await handler({ data: { search: 'a%,title.neq.test' }, context: { userId: "owner", supabase: f.db } })).toEqual({ rows: [] });
    expect(f.bounds['limit']).toBe(200);
    expect(typeof f.bounds['since']).toBe('string'); expect(typeof f.bounds['until']).toBe('string');
    expect(String(f.bounds['filter']).includes('ilike."')).toBe(true);
  });
  it("never issues an order query for an oversized period", async () => {
    const f = fixture();
    await expect(handler({ data: { sinceDays: 3650 }, context: { userId: "owner", supabase: f.db } })).rejects.toThrow();
    expect(f.bounds).toEqual({});
  });
});