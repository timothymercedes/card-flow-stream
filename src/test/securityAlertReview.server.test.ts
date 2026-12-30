import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;
const state = { events: [] as Row[], log: [] as Row[], failLog: false, staff: true };
function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null, inserted = false, head = false, range: [number, number] | null = null;
  const rows = () => (table === "security_events" ? state.events : table === "admin_action_log" ? state.log : table === "user_roles" ? (state.staff ? [{ role: "owner" }] : []) : []);
  const q: any = {
    select: (_c: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
    order: () => q, limit: () => q, ilike: () => q,
    range: (a: number, b: number) => { range = [a, b]; return q; },
    eq: (c: string, v: unknown) => { if (table !== "user_roles") filters.push((r) => r[c] === v); return q; },
    in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
    not: () => q,
    or: (expr: string) => { expect(expr).toBe("event.neq.new_device,risk_level.neq.low"); filters.push((r) => r["event"] !== "new_device" || r["risk_level"] !== "low"); return q; },
    update: (p: Row) => { patch = p; return q; },
    insert: (r: Row) => { inserted = true; if (!(table === "admin_action_log" && state.failLog)) rows().push(r); return q; },
    then: (ok: (v: unknown) => unknown) => {
      if (inserted) return Promise.resolve({ data: null, error: table === "admin_action_log" && state.failLog ? { message: "down" } : null }).then(ok);
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (patch) { for (const r of hit) Object.assign(r, patch); return Promise.resolve({ data: null, count: hit.length, error: null }).then(ok); }
      const sorted = [...hit].sort((a, b) => String(b["created_at"]).localeCompare(String(a["created_at"])));
      return Promise.resolve({ data: head ? null : range ? sorted.slice(range[0], range[1] + 1) : sorted, count: hit.length, error: null }).then(ok);
    },
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (t: string) => query(t) } }));

const ev = (id: string, user: string, event: string, risk: string, status = "open"): Row => ({ id, user_id: user, event, risk_level: risk, status, created_at: `2026-12-${id.padStart(2, "0")}T00:00:00Z`, details: {} });
const load = () => import("@/lib/trustSafety.server");
const NOTE = "Checked: all my own browsers";

describe("security alert review is saved, audited and counted from the records", () => {
  beforeEach(() => {
    state.failLog = false; state.staff = true; state.log = [];
    state.events = [ev("1", "a", "new_device", "low"), ev("2", "a", "new_device", "low"), ev("3", "a", "new_device_new_country", "medium"), ev("4", "b", "new_device", "low"), ev("5", "b", "recognised_browser", "low", "resolved")];
  });
  it("a routine review closes only one account's routine alerts and leaves its investigation open", async () => {
    const { resolveSecurityAlerts, securityAlertCounts } = await load();
    expect(await resolveSecurityAlerts("owner", "a", NOTE, "routine")).toEqual({ resolved: 2, remaining: 0 });
    expect(state.events.filter((e) => e["status"] === "open").map((e) => e["id"])).toEqual(["3", "4"]);
    expect(state.events[0]).toMatchObject({ status: "resolved", resolved_by: "owner", resolution_note: NOTE, created_at: "2026-12-01T00:00:00Z" });
    expect(state.log).toHaveLength(1); expect(state.log[0]).toMatchObject({ action: "security_routine_alerts_reviewed", subject_user_id: "a" });
    expect(await securityAlertCounts("owner")).toMatchObject({ open: 2, openRoutine: 1, openInvestigation: 1, investigationAccounts: 1, complete: true });
  });
  it("a review of every routine alert never sweeps up an investigation", async () => {
    const { resolveSecurityAlerts } = await load();
    expect(await resolveSecurityAlerts("owner", null, NOTE, "routine")).toEqual({ resolved: 3, remaining: 0 });
    expect(state.events.find((e) => e["id"] === "3")!["status"]).toBe("open");
    expect(state.log[0]).toMatchObject({ action: "security_routine_alerts_reviewed_all", subject_user_id: null });
  });
  it("an investigation review closes only that account's investigation alerts and updates the badge count", async () => {
    const { resolveSecurityAlerts, securityAlertCounts } = await load();
    expect(await resolveSecurityAlerts("owner", "a", NOTE, "investigation")).toEqual({ resolved: 1, remaining: 0 });
    expect((await securityAlertCounts("owner")).investigationAccounts).toBe(0);
    expect(state.events.filter((e) => e["status"] === "open")).toHaveLength(3);
  });
  it("changes nothing when the review cannot be written to the administration history", async () => {
    state.failLog = true;
    const { resolveSecurityAlerts } = await load();
    await expect(resolveSecurityAlerts("owner", "a", NOTE, "routine")).rejects.toThrow(/nothing was changed/);
    expect(state.events.filter((e) => e["status"] === "open")).toHaveLength(4);
  });
  it("refuses anyone who is not the Owner or an Administrator", async () => {
    state.staff = false;
    const { resolveSecurityAlerts, securityAlerts } = await load();
    await expect(resolveSecurityAlerts("member", "a", NOTE, "routine")).rejects.toThrow("forbidden");
    await expect(securityAlerts("member", { status: "open", kind: "all", severity: "all", sinceDays: 0, account: "", page: 1 })).rejects.toThrow("forbidden");
    expect(state.events.filter((e) => e["status"] === "open")).toHaveLength(4);
  });
  it("Needs review lists only accounts with unresolved alerts, with exact totals", async () => {
    const { securityAlerts } = await load();
    const r = await securityAlerts("owner", { status: "open", kind: "investigation", severity: "all", sinceDays: 0, account: "", page: 1 });
    expect(r.accounts.map((a) => a.userId)).toEqual(["a"]);
    expect(r.accounts[0]).toMatchObject({ openInvestigation: 1, openRoutine: 0, kinds: { new_device_new_country: 1 } });
    expect(r.totals).toEqual({ open: 4, openRoutine: 3, openInvestigation: 1, investigationAccounts: 1, routineAccounts: 2 });
    expect(r).toMatchObject({ complete: true, page: 1, pages: 1 });
  });
});
