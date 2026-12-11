import { describe, expect, it } from "vitest";
import { filterInvestigations, groupAlerts, type SecurityEvent } from "./signInAlerts";

const ev = (id: string, user: string, event: string, risk: string, at: string, status = "open"): SecurityEvent => ({ id, user_id: user, event, risk_level: risk, status, created_at: at, country: null, resolved_at: null, resolution_note: null });
const events = [
  ev("1", "a", "new_device", "low", "2026-12-01T00:00:00Z"), ev("2", "a", "new_device", "low", "2026-12-02T00:00:00Z"), ev("3", "a", "new_device", "low", "2026-12-03T00:00:00Z"),
  ev("4", "b", "new_device_new_country", "medium", "2026-12-02T12:00:00Z"), ev("5", "c", "new_device", "low", "2026-11-01T00:00:00Z", "resolved"),
];

describe("security alerts grouped by account", () => {
  const groups = groupAlerts(events, new Map([["a", "alice"], ["b", "bob"]]));
  it("makes one investigation per account and keeps every event with its original time", () => {
    expect(groups).toHaveLength(3);
    const a = groups.find((g) => g.userId === "a")!;
    expect(a.total).toBe(3); expect(a.events.map((e) => e.id)).toEqual(["3", "2", "1"]);
    expect(a.firstAt).toBe("2026-12-01T00:00:00Z"); expect(a.lastAt).toBe("2026-12-03T00:00:00Z");
    expect(groups.reduce((n, g) => n + g.events.length, 0)).toBe(events.length);
  });
  it("puts the most serious account first, whatever the number of alerts", () => { expect(groups[0]!.userId).toBe("b"); });
  it("filters by severity, status, account and date", () => {
    expect(filterInvestigations(groups, { severity: "medium" }).map((g) => g.userId)).toEqual(["b"]);
    expect(filterInvestigations(groups, { status: "resolved" }).map((g) => g.userId)).toEqual(["c"]);
    expect(filterInvestigations(groups, { account: "@ali" }).map((g) => g.userId)).toEqual(["a"]);
    expect(filterInvestigations(groups, { sinceDays: 7, now: Date.parse("2026-12-04T00:00:00Z") }).map((g) => g.userId).sort()).toEqual(["a", "b"]);
  });
});
