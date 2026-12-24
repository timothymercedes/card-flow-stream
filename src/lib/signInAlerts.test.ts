import { describe, expect, it } from "vitest";
import { filterInvestigations, groupAlerts, groupSessions, sessionForEvent, type SecurityEvent } from "./signInAlerts";
import { isRelatedSession, isUnfamiliarDevice, requestNetworkAddress, shouldAnnounce } from "./loginAlert";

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

describe("repeated new-device alerts from one browser", () => {
  const list: SecurityEvent[] = [
    { ...ev("1", "a", "new_device", "low", "2026-12-01T00:00:00Z"), session: "chrome.home" }, { ...ev("2", "a", "new_device", "low", "2026-12-02T00:00:00Z"), session: "chrome.home" },
    { ...ev("3", "a", "new_device", "low", "2026-12-03T00:00:00Z", "resolved"), session: "chrome.home" }, { ...ev("4", "a", "new_device", "low", "2026-12-04T00:00:00Z"), session: "safari.cafe" },
    { ...ev("5", "a", "new_device_new_country", "medium", "2026-12-05T00:00:00Z"), session: "chrome.home" }, ev("6", "a", "new_device", "low", "2026-12-06T00:00:00Z"),
    { ...ev("7", "a", "impossible_travel", "high", "2026-12-07T00:00:00Z"), session: "chrome.home" },
  ];
  const groups = groupSessions(list);
  it("shows alerts from the same browser and network together and keeps every one with its own time", () => {
    const home = groups.find((g) => g.session === "chrome.home")!;
    expect(home.events.map((e) => e.id)).toEqual(["3", "2", "1"]); expect(home.open).toBe(2);
    expect(home.firstAt).toBe("2026-12-01T00:00:00Z");
    expect(groups.reduce((n, g) => n + g.events.length, 0)).toBe(list.length);
  });
  it("never folds a new-country, impossible-travel or unidentified alert into a session group", () => {
    for (const id of ["5", "6", "7"]) expect(groups.find((g) => g.events.some((e) => e.id === id))!.total).toBe(1);
  });
  it("matches an older alert to the sign-in record written just before it, and to nothing when none is close", () => {
    const marks = [{ at: 1000, key: "a.b" }, { at: 500_000, key: "c.d" }];
    expect(sessionForEvent(marks, 1400)).toBe("a.b"); expect(sessionForEvent(marks, 100_000)).toBeNull();
  });
  it("a shared network alone never makes a device related", () => {
    const history = [{ device_hash: "d1", ua_hash: "chrome", network_hash: "home" }];
    expect(isRelatedSession(history, "firefox", "home")).toBe(false);
    expect(isRelatedSession(history, "chrome", "home")).toBe(true);
    expect(isRelatedSession(history, null, "home")).toBe(false);
    expect(isUnfamiliarDevice(history, "d2")).toBe(true); // still an alert either way
  });
  it("groups sign-ins that report no network only with each other, so they are announced once a day too", () => {
    const history = [{ device_hash: "d1", ua_hash: "chrome", network_hash: null }, { device_hash: "d0", ua_hash: "chrome", network_hash: "home" }];
    expect(isRelatedSession(history, "chrome", null)).toBe(true);
    expect(isRelatedSession(history, "firefox", null)).toBe(false);
    expect(isRelatedSession([{ device_hash: "d0", ua_hash: "chrome", network_hash: "home" }], "chrome", null)).toBe(false);
    expect(isRelatedSession([{ device_hash: "d1", ua_hash: "chrome", network_hash: null }], "chrome", "cafe")).toBe(false);
    expect(shouldAnnounce({ newCountry: false, related: true, announcedInLastDay: true })).toBe(false);
  });
  it("takes the network from the address the hosting edge saw before a forwarded one", () => {
    expect(requestNetworkAddress("203.0.113.9", "198.51.100.1")).toBe("203.0.113.9");
    expect(requestNetworkAddress(null, "198.51.100.1, 10.0.0.1")).toBe("198.51.100.1");
    expect(requestNetworkAddress(undefined, undefined)).toBeNull();
    expect(requestNetworkAddress("not an address", "")).toBeNull();
  });
  it("announces a related session once a day, and a new country or unrelated device every time", () => {
    expect(shouldAnnounce({ newCountry: false, related: true, announcedInLastDay: true })).toBe(false);
    expect(shouldAnnounce({ newCountry: false, related: true, announcedInLastDay: false })).toBe(true);
    expect(shouldAnnounce({ newCountry: true, related: true, announcedInLastDay: true })).toBe(true);
    expect(shouldAnnounce({ newCountry: false, related: false, announcedInLastDay: true })).toBe(true);
  });
});
