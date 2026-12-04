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
    expect(Object.keys(EXPECTED_INTERVAL_MINUTES).sort()).toEqual(["auction-ending", "bazaar-cj-scan", "bazaar-shopify-sync", "daily-buyer-digest", "expire-offers", "financial-reconciliation", "fraud-sweep", "shipping-reminders", "show-reminders", "stripe-reconciliation"]);
  });
});
