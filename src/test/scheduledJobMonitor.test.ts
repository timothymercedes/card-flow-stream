// Run history for scheduled endpoints: what is recorded, what never is, and the health rule.
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], error: null as null | { code: string }, inserts: 0 }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (_t: string) => ({ insert: async (row: Record<string, unknown>) => { db.inserts++; if (!db.error) db.rows.push(row); return { error: db.error }; } }),
    rpc: async () => ({ data: 0, error: null }),
  },
}));

import { monitorScheduledJob, resetScheduledJobMonitorForTests } from "@/lib/scheduledJobMonitor.server";
import { EXPECTED_INTERVAL_MINUTES, jobHealth, summarizeJobBody } from "@/lib/scheduledJobHealth";

const ctx = { request: new Request("https://example.invalid/x", { method: "POST" }) };
beforeEach(() => { db.rows = []; db.error = null; db.inserts = 0; resetScheduledJobMonitorForTests(); vi.spyOn(Math, "random").mockReturnValue(0.5); });

describe("monitorScheduledJob", () => {
  it("records a finished run and returns the handler's answer unchanged", async () => {
    const res = await monitorScheduledJob("expire-offers", async () => Response.json({ ok: true, expired: 2 }))(ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, expired: 2 });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ job: "expire-offers", http_status: 200, ok: true });
    expect(String(db.rows[0]?.["summary"])).toContain('"expired":2');
  });
  it("never records a refused caller", async () => {
    const res = await monitorScheduledJob("expire-offers", async () => new Response("no", { status: 401 }))(ctx);
    expect(res.status).toBe(401);
    expect(db.inserts).toBe(0);
  });
  it("records a server error and a 200 that reports ok:false as failed runs", async () => {
    await monitorScheduledJob("fraud-sweep", async () => new Response("boom", { status: 500 }))(ctx);
    await monitorScheduledJob("bazaar-cj-scan", async () => Response.json({ ok: false, error: "x" }))(ctx);
    expect(db.rows.map((r) => r["ok"])).toEqual([false, false]);
  });
  it("records a thrown handler as failed and rethrows", async () => {
    await expect(monitorScheduledJob("show-reminders", async () => { throw new Error("down"); })(ctx)).rejects.toThrow("down");
    expect(db.rows[0]).toMatchObject({ job: "show-reminders", ok: false, http_status: 500 });
  });
  it("a missing history table never breaks the job and is not retried on every run", async () => {
    db.error = { code: "PGRST205" };
    const a = await monitorScheduledJob("expire-offers", async () => Response.json({ ok: true }))(ctx);
    const b = await monitorScheduledJob("expire-offers", async () => Response.json({ ok: true }))(ctx);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(db.inserts).toBe(1);
  });
});

describe("summarizeJobBody", () => {
  it("removes anything shaped like a credential and caps the length", () => {
    const s = summarizeJobBody(`{"e":"Bearer abc.def key sk_test_1234567890abcdef eyJhbGciOiJIUzI1NiJ9.payload.sig ${"x".repeat(900)}"}`);
    expect(s).not.toMatch(/sk_test_1234|abc\.def|eyJhbGci/);
    expect(s.length).toBeLessThanOrEqual(500);
  });
});

describe("jobHealth", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
  it("ok when the last success is inside the interval plus grace", () => {
    expect(jobHealth({ intervalMinutes: 5, lastOkAt: at(12), lastRunAt: at(12), lastRunOk: true, now })).toBe("ok");
    expect(jobHealth({ intervalMinutes: 1440, lastOkAt: at(1440 + 60), lastRunAt: at(1500), lastRunOk: true, now })).toBe("ok");
  });
  it("late when calls stopped arriving (a lost call is not a failure of the job itself)", () => {
    expect(jobHealth({ intervalMinutes: 5, lastOkAt: at(40), lastRunAt: at(40), lastRunOk: true, now })).toBe("late");
    expect(jobHealth({ intervalMinutes: 1440, lastOkAt: at(2 * 1440 + 30), lastRunAt: at(2 * 1440 + 30), lastRunOk: true, now })).toBe("late");
  });
  it("failing when the newest run failed and no recent success exists", () => {
    expect(jobHealth({ intervalMinutes: 60, lastOkAt: at(400), lastRunAt: at(10), lastRunOk: false, now })).toBe("failing");
  });
  it("never_ran without any record", () => {
    expect(jobHealth({ intervalMinutes: 60, lastOkAt: null, lastRunAt: null, lastRunOk: null, now })).toBe("never_ran");
  });
  it("knows every scheduled endpoint that is wrapped", () => {
    expect(Object.keys(EXPECTED_INTERVAL_MINUTES).sort()).toEqual(["auction-ending", "bazaar-cj-scan", "bazaar-shopify-sync", "daily-buyer-digest", "expire-offers", "financial-reconciliation", "fraud-sweep", "live-tracking-sync", "payout-control-monitor", "pickup-safe-exit", "seller-tier-review", "shipping-reminders", "show-reminders", "stripe-reconciliation", "withdrawal-sender"]);
  });
});

describe("monitorScheduledJob with the scheduler's credential: open at start, close at finish", () => {
  const trusted = () => ({ request: new Request("https://example.invalid/x", { method: "POST", headers: { authorization: "Bearer test-cron-secret-value" } }) });
  const table = { rows: [] as Record<string, unknown>[], openFails: false };
  const admin = {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        const run = async () => { if (table.openFails) return { data: null, error: { code: "57014" } }; const r = { id: table.rows.length + 1, ...row }; table.rows.push(r); return { data: { id: r["id"] }, error: null }; };
        return { select: () => ({ single: run }), then: (ok: (v: unknown) => unknown) => run().then(ok) };
      },
      update: (patch: Record<string, unknown>) => ({ eq: (_c: string, id: number) => ({ is: async () => { const r = table.rows.find((x) => x["id"] === id && x["finished_at"] == null); if (r) Object.assign(r, patch); return { error: null }; } }) }),
    }),
    rpc: async () => ({ data: 0, error: null }),
  };
  beforeEach(async () => {
    table.rows = []; table.openFails = false;
    process.env["LOVABLE_CRON_SECRET"] = "test-cron-secret-value";
    const mod = await import("@/integrations/supabase/client.server");
    Object.assign(mod.supabaseAdmin as object, admin);
  });

  it("one row per run: opened before the work, closed with the result", async () => {
    let seenDuringWork: unknown;
    await monitorScheduledJob("stripe-reconciliation", async () => { seenDuringWork = structuredClone(table.rows[0]); return Response.json({ ok: true, checked: 4 }); })(trusted());
    expect(seenDuringWork).toMatchObject({ job: "stripe-reconciliation" });
    expect((seenDuringWork as Record<string, unknown>)["finished_at"]).toBeUndefined();
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]).toMatchObject({ http_status: 200, ok: true });
    expect(typeof table.rows[0]?.["finished_at"]).toBe("string");
  });
  it("a run that is cut off leaves its open row behind", async () => {
    const never = monitorScheduledJob("bazaar-shopify-sync", () => new Promise<Response>(() => {}))(trusted());
    await new Promise((r) => setTimeout(r, 20));
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]?.["finished_at"]).toBeUndefined();
    void never;
  });
  it("a thrown handler closes its row as failed", async () => {
    await expect(monitorScheduledJob("fraud-sweep", async () => { throw new Error("down"); })(trusted())).rejects.toThrow("down");
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]).toMatchObject({ ok: false, http_status: 500 });
  });
  it("a wrong credential opens nothing", async () => {
    const bad = { request: new Request("https://example.invalid/x", { method: "POST", headers: { authorization: "Bearer wrong" } }) };
    const res = await monitorScheduledJob("expire-offers", async () => new Response("no", { status: 401 }))(bad);
    expect(res.status).toBe(401);
    expect(table.rows).toHaveLength(0);
  });
  it("if the row cannot be opened, the job still runs and its result is still saved", async () => {
    table.openFails = true;
    const p = monitorScheduledJob("expire-offers", async () => { table.openFails = false; return Response.json({ ok: true }); })(trusted());
    expect((await p).status).toBe(200);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]).toMatchObject({ ok: true, duration_ms: expect.any(Number) });
  });
});
