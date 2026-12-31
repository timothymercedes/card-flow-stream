import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;
const state = { signals: [] as Row[], events: [] as Row[], notices: [] as Row[], roles: [] as Row[], orders: [] as Row[], failRead: false };
let seq = 0;
function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let inserted: Row | null = null;
  const rows = () => (table === "account_security_signals" ? state.signals : table === "security_events" ? state.events : table === "user_roles" ? state.roles : table === "orders" ? state.orders : []);
  const q: any = {
    select: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }),
    eq: (c: string, v: unknown) => { const [col, key] = c.split("->>"); filters.push((r) => (key ? r[col!]?.[key] : r[c]) === v); return q; },
    neq: (c: string, v: unknown) => { filters.push((r) => r[c] !== v); return q; },
    is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q; },
    in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
    not: (c: string) => { filters.push((r) => r[c] != null); return q; },
    gte: (c: string, v: string) => { filters.push((r) => r[c] >= v); return q; },
    lt: (c: string, v: string) => { filters.push((r) => r[c] < v); return q; },
    contains: () => q,
    insert: (r: Row) => { inserted = { id: `id${String(++seq).padStart(4, "0")}`, created_at: new Date(Date.now() + seq).toISOString(), ...r }; rows().push(inserted); return q; },
    single: () => Promise.resolve({ data: inserted, error: null }),
    then: (ok: (v: unknown) => unknown) => {
      if (state.failRead && table === "account_security_signals" && !inserted && filters.length === 1) return Promise.resolve({ data: null, error: { message: "down" } }).then(ok);
      return Promise.resolve({ data: inserted ? [inserted] : rows().filter((r) => filters.every((f) => f(r))).sort((a, b) => String(a["created_at"]).localeCompare(String(b["created_at"]))), error: null }).then(ok);
    },
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (t: string) => query(t), rpc: (_n: string, a: Row) => { state.notices.push(a); return Promise.resolve({ data: null, error: null }); } } }));
vi.mock("@/lib/trustSafety.server", () => ({ assertOwnerOrAdmin: async () => undefined }));

const CHROME = (v: string) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v} Safari/537.36`;
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const sign = async (deviceId: string, over: Partial<{ ip: string | null; userAgent: string; country: string | null; userId: string; lat: number | null; lon: number | null }> = {}) => {
  const { recordSessionSignal } = await import("@/lib/accountSecurity.server");
  return recordSessionSignal({ userId: "u1", deviceId, ip: "203.0.113.9", userAgent: CHROME("131.0.0.0"), country: "US", lat: null, lon: null, ...over });
};
const alerts = () => state.notices.filter((n) => n["_user_id"] === "u1").length;

describe("new-device sign-in alerts", () => {
  beforeEach(() => { process.env["SECURITY_SIGNAL_PEPPER"] = "test-pepper"; state.signals = []; state.events = []; state.notices = []; state.roles = []; state.orders = []; state.failRead = false; seq = 0; });

  it("never alerts on the first sign-in of an account", async () => {
    await sign("d1");
    expect(alerts()).toBe(0); expect(state.events).toHaveLength(0); expect(state.signals).toHaveLength(1);
  });
  it("keeps a device recognised after hundreds of later sign-in records", async () => {
    await sign("d1");
    const old = state.signals[0]!;
    old["created_at"] = "2026-01-01T00:00:00.000Z";
    for (let i = 0; i < 400; i++) state.signals.push({ ...old, id: `f${i}`, device_hash: `other${i}`, ua_hash: "x", network_hash: "y", created_at: `2026-06-01T00:00:${String(i % 60).padStart(2, "0")}.000Z` });
    await sign("d1", { ip: "198.51.100.7", userAgent: SAFARI });
    expect(alerts()).toBe(0); expect(state.events).toHaveLength(0);
  });
  it("recognises the same browser on the same network with a new device ID: recorded and closed, no alert", async () => {
    await sign("d1");
    await sign("d2");
    expect(alerts()).toBe(0);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event: "recognised_browser", status: "resolved" });
    expect(state.signals).toHaveLength(2);
  });
  it("still recognises it after a browser update", async () => {
    await sign("d1");
    await sign("d2", { userAgent: CHROME("132.0.6834.83") });
    expect(alerts()).toBe(0);
  });
  it("alerts once for a different browser on the same network, and for the same browser on another network", async () => {
    await sign("d1");
    await sign("d2", { userAgent: SAFARI });
    expect(alerts()).toBe(1);
    await sign("d3", { ip: "198.51.100.7" });
    expect(alerts()).toBe(2);
    // One signal alone is routine: the member is told, the record is kept and closed, and staff are not asked to review it.
    expect(state.events.filter((e) => e["event"] === "new_device" && e["status"] === "resolved")).toHaveLength(2);
    expect(state.events.filter((e) => e["status"] !== "resolved")).toHaveLength(0);
  });
  it("always alerts for a new country, even from a familiar browser", async () => {
    await sign("d1");
    await sign("d2", { country: "BR" });
    expect(alerts()).toBe(1); expect(state.events[0]).toMatchObject({ event: "new_device_new_country", risk_level: "medium" });
  });
  it("does not call a country new when no earlier sign-in has a known country", async () => {
    await sign("d1", { country: null });
    await sign("d2", { country: "US" });
    expect(alerts()).toBe(0);
    expect(state.events.some((e: { event?: string }) => e.event === "new_device_new_country")).toBe(false);
  });
  it("records travel on a known device without an alert or a staff review", async () => {
    await sign("d1");
    for (const r of state.signals) r["created_at"] = new Date(Date.now() - 30 * 3_600_000).toISOString();
    await sign("d1", { country: "BR", ip: "198.51.100.7" });
    expect(alerts()).toBe(0);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event: "known_device_new_location", status: "resolved" });
  });
  it("opens one investigation when the account buys from two distant unfamiliar devices at the same time", async () => {
    await sign("d1", { lat: 40.71, lon: -74.0 }); // New York, long-standing device
    for (const r of state.signals) r["created_at"] = new Date(Date.now() - 72 * 3_600_000).toISOString();
    await sign("d2", { userAgent: SAFARI, ip: "198.51.100.7", lat: 34.05, lon: -118.24 }); // Los Angeles, new device
    expect(state.events.filter((e) => e["status"] !== "resolved")).toHaveLength(0); // nothing else unusual yet
    state.orders.push({ id: "o1", buyer_id: "u1", paid_at: new Date().toISOString() });
    await sign("d3", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0", ip: "192.0.2.44", lat: 41.88, lon: -87.63 }); // Chicago, another new device
    const open = state.events.filter((e) => e["status"] !== "resolved");
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ event: "concurrent_sessions", risk_level: "medium" });
    expect(open[0]!["details"].reasons).toEqual(["unfamiliar_device", "concurrent_distant_sessions", "purchases_during_risk"]);
    expect(open[0]!["details"].advice).toBe("ask_member_to_verify");
  });
  it("never matches a sign-in without a network to a known network", async () => {
    await sign("d1");
    await sign("d2", { ip: null, country: null });
    expect(alerts()).toBe(1);
    await sign("d3", { ip: null, country: null });
    expect(alerts()).toBe(1); // the second one without a network is the same test browser again
  });
  it("does not report the same device twice within six hours", async () => {
    await sign("d1"); await sign("d2", { userAgent: SAFARI });
    expect((await sign("d2", { userAgent: SAFARI })).recorded).toBe(false);
    expect(alerts()).toBe(1); expect(state.signals).toHaveLength(2);
  });
  it("two tabs reporting together send one alert", async () => {
    await sign("d1");
    await Promise.all([sign("d2", { userAgent: SAFARI }), sign("d2", { userAgent: SAFARI })]);
    expect(alerts()).toBe(1);
  });
  it("tells the Owner when a staff account signs in from an unfamiliar device, and not for a recognised one", async () => {
    state.roles = [{ user_id: "u1", role: "admin" }, { user_id: "owner", role: "owner" }];
    await sign("d1"); await sign("d2");
    expect(state.notices.filter((n) => n["_user_id"] === "owner")).toHaveLength(0);
    await sign("d3", { userAgent: SAFARI });
    expect(state.notices.filter((n) => n["_user_id"] === "owner")).toHaveLength(1);
  });
  it("sends no alert on a guess when the history cannot be read, and still records the sign-in", async () => {
    await sign("d1");
    state.failRead = true;
    await sign("d2", { userAgent: SAFARI });
    expect(alerts()).toBe(0); expect(state.signals).toHaveLength(2);
  });
  it("announces a device again after the member removed it, once, and keeps the history", async () => {
    await sign("d1"); await sign("d2", { userAgent: SAFARI });
    expect(alerts()).toBe(1);
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    for (const r of state.signals) r["created_at"] = hoursAgo(30);
    state.events.push({ id: "forget1", user_id: "u1", event: "device_forgotten", status: "resolved", details: { device: state.signals[1]!["device_hash"] }, created_at: hoursAgo(20) });
    await sign("d2", { userAgent: SAFARI });
    expect(alerts()).toBe(2);
    for (const r of state.signals) if (r["created_at"] > hoursAgo(10)) r["created_at"] = hoursAgo(8);
    await sign("d2", { userAgent: SAFARI });
    expect(alerts()).toBe(2); // signed in since it was removed: recognised again
    await sign("d1");
    expect(alerts()).toBe(2); // removing one device never affects another
    expect(state.signals).toHaveLength(5);
  });
});
