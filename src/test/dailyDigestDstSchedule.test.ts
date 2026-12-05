// The two-schedule replacement for the daily buyer digest (13:00 and 14:00 UTC, both carrying
// { timeZone: "America/New_York", localHour: 9 }): exactly one run per day, always at 9 AM New York.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { localHourIn, parseLocalHourGate, passesLocalHourGate } from "@/lib/scheduleLocalHour";

const effects = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@/integrations/supabase/client.server", () => {
  const chain = (path: string): any => new Proxy(function () {}, {
    get: (_t, prop) => prop === "then" ? (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve) : chain(`${path}.${String(prop)}`),
    apply: () => { effects.calls.push(`db:${path}`); return chain(path); },
  });
  return { supabaseAdmin: chain("admin") };
});
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: async () => { effects.calls.push("email"); } }));
vi.mock("@/lib/email-templates/registry", () => ({ TEMPLATES: {} }));
vi.mock("@/server/email.server", () => ({ sendEmail: async () => { effects.calls.push("email"); } }));
vi.mock("@/server/push.server", () => ({ sendPushToUsers: async () => { effects.calls.push("push"); } }));

const BODY = { timeZone: "America/New_York", localHour: 9 };
const gate = parseLocalHourGate(BODY);

describe("two schedules, one 9 AM New York run every day", () => {
  for (const year of [2027, 2028]) {
    it(`${year}: every day exactly one of the 13:00 / 14:00 UTC calls runs, and it is 9 AM in New York`, () => {
      let summerDays = 0, winterDays = 0;
      for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d = new Date(d.getTime() + 86400_000)) {
        // The scheduler may fire up to ~30 s after the minute.
        const a = new Date(d.getTime() + 13 * 3600_000 + 29_000), b = new Date(d.getTime() + 14 * 3600_000 + 29_000);
        const ra = passesLocalHourGate(a, gate), rb = passesLocalHourGate(b, gate);
        expect([ra, rb].filter(Boolean), d.toISOString()).toHaveLength(1);
        expect(localHourIn(ra ? a : b, "America/New_York")).toBe(9);
        if (ra) summerDays++; else winterDays++;
      }
      expect(summerDays).toBeGreaterThan(200);
      expect(winterDays).toBeGreaterThan(100);
    });
  }
  it("the changeover days themselves run once at 9 AM (Mar 14 and Nov 7 2027)", () => {
    expect(passesLocalHourGate(new Date("2027-03-14T13:00:10Z"), gate)).toBe(true);
    expect(passesLocalHourGate(new Date("2027-03-14T14:00:10Z"), gate)).toBe(false);
    expect(passesLocalHourGate(new Date("2027-11-07T13:00:10Z"), gate)).toBe(false);
    expect(passesLocalHourGate(new Date("2027-11-07T14:00:10Z"), gate)).toBe(true);
  });
});

describe("digest endpoint with the gate", () => {
  const saved = process.env["LOVABLE_CRON_SECRET"];
  beforeAll(() => { process.env["LOVABLE_CRON_SECRET"] = "managed-fixture"; });
  afterAll(() => { if (saved === undefined) delete process.env["LOVABLE_CRON_SECRET"]; else process.env["LOVABLE_CRON_SECRET"] = saved; vi.useRealTimers(); });
  beforeEach(() => { effects.calls = []; });
  const call = async (at: string, body: unknown, auth = "Bearer managed-fixture") => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(at));
    const mod: any = await import("../routes/api/public/hooks/daily-buyer-digest.ts");
    const res: Response = await mod.Route.options.server.handlers.POST({ request: new Request("https://example.invalid/api/public/hooks/daily-buyer-digest", { method: "POST", headers: { "content-type": "application/json", authorization: auth }, body: JSON.stringify(body) }) });
    return res;
  };
  it("the off-hour call answers skipped and reads nothing, sends nothing", async () => {
    const res = await call("2027-07-01T14:00:10Z", BODY);
    expect(await res.json()).toEqual({ ok: true, skipped: "outside_local_hour" });
    // Only the run-history bookkeeping (open the run, close the run) may touch the database.
    expect(effects.calls.filter((c) => c !== "db:admin.from" && !c.startsWith("db:admin.from.insert") && !c.startsWith("db:admin.from.update"))).toEqual([]);
    expect(effects.calls).not.toContain("email");
  });
  it("the on-hour call runs the digest", async () => {
    const res = await call("2027-07-01T13:00:10Z", BODY);
    const j = await res.json();
    expect(res.status).toBe(200);
    expect(j.skipped).toBeUndefined();
  });
  it("today's schedule (empty body) keeps running after the release", async () => {
    const res = await call("2027-07-01T14:00:10Z", {});
    expect((await res.json()).skipped).toBeUndefined();
  });
  it("an unauthorised call is refused before the gate or any work", async () => {
    const res = await call("2027-07-01T13:00:10Z", BODY, "Bearer wrong");
    expect(res.status).toBe(401);
    expect(effects.calls).toEqual([]);
  });
});
