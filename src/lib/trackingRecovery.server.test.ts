import { describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";

const notices: string[] = [];
vi.mock("./teamLiveTracking.server", async (orig) => ({ ...(await orig<typeof import("./teamLiveTracking.server")>()), notifyCarrierEvent: async (_db: unknown, _id: string, e: { status_details?: string }) => { notices.push(e.status_details ?? ""); } }));

import { recoverOrderTracking, recoveryWindow, runTrackingRecovery, scanId, webhookEventKey } from "./trackingRecovery.server";
import type { ClaimStore } from "./carrierEventClaim.server";

const ORDER = { id: "11111111-1111-4111-8111-111111111111", tracking_number: "9300120000000000000001", carrier: "USPS", shipped_at: null };
const scan = (status: string, at: string, details: string, city = "Rochester") => ({ status, status_date: at, status_details: details, location: { city, state: "NY", country: "US" } });
const ARRIVE = scan("TRANSIT", "2026-12-15T20:25:00Z", "Arrived at USPS facility");
const DEPART = scan("TRANSIT", "2026-12-15T22:22:00Z", "Departed USPS facility");

function memoryStore(done: string[] = []): ClaimStore & { keys: Map<string, boolean> } {
  const keys = new Map<string, boolean>(done.map((k) => [k, true]));
  return { keys,
    insert: async (k) => (keys.has(k) ? "exists" : (keys.set(k, false), "ok")),
    isProcessed: async (k) => keys.get(k) === true,
    takeover: async () => false,
    finish: async (k) => (keys.get(k) === false ? (keys.set(k, true), true) : false),
    fail: async (k) => { keys.delete(k); },
  };
}
/** A stand-in database that keeps the order's history the way the real steps write it. */
function memoryDb(events: { tracking_status: string; scan_a: string | null; scan_b: string | null }[] = [], opts: { failRpc?: boolean } = {}) {
  const applied: { status: string; source: string; raw: Record<string, unknown> }[] = [];
  const db = {
    applied,
    from(table: string) {
      if (table === "shipment_events") return { select: () => ({ eq: () => ({ in: () => ({ limit: async () => ({ data: events, error: null }) }) }) }), insert: async () => ({ error: null }) };
      return { select: () => ({ eq: () => ({ single: async () => ({ data: { first_scan_at: applied.length ? "x" : null, tracking_number: ORDER.tracking_number }, error: null }) }) }) };
    },
    rpc: async (_fn: string, a: { _status: string; _source: string; _tracking_status: string; _raw: Record<string, unknown> }) => {
      if (opts.failRpc) return { error: { code: "X" } };
      applied.push({ status: a._status, source: a._source, raw: a._raw });
      events.push({ tracking_status: a._tracking_status, scan_a: null, scan_b: String(a._raw["status_date"]) });
      return { error: null };
    },
  };
  return db;
}
const track = (history: object[], eta: string | null = "2026-12-17T00:00:00Z") => ({ carrier: "usps", tracking_number: ORDER.tracking_number, eta, tracking_history: history, tracking_status: history[history.length - 1] }) as never;

describe("missed carrier scan recovery", () => {
  it("uses the same key as the signed webhook for one scan", () => {
    const expected = createHash("sha256").update([ORDER.tracking_number, ORDER.id, "TRANSIT", ARRIVE.status_date, ARRIVE.status_details, "live"].join("|")).digest("hex");
    expect(webhookEventKey(ORDER.tracking_number, ORDER.id, ARRIVE)).toBe(expected);
  });

  it("records two missed scans once each, oldest first, with the carrier's estimate, and notifies only for the newest", async () => {
    notices.length = 0;
    const db = memoryDb(), store = memoryStore();
    const first = await recoverOrderTracking(db as never, ORDER, track([DEPART, ARRIVE]), store);
    expect(first).toEqual({ applied: 2, known: 0, failed: 0 });
    expect(db.applied.map((a) => a.raw["status_details"])).toEqual(["Arrived at USPS facility", "Departed USPS facility"]);
    expect(db.applied.every((a) => a.source === "carrier_easypost_recovery" && a.raw["eta"] === "2026-12-17T00:00:00Z")).toBe(true);
    expect(db.applied.map((a) => a.status)).toEqual(["shipped", "in_transit"]);
    expect(notices).toEqual(["Departed USPS facility"]);
    // The next five-minute run finds nothing new: no second record, no second notice.
    const again = await recoverOrderTracking(db as never, ORDER, track([DEPART, ARRIVE]), store);
    expect(again).toEqual({ applied: 0, known: 2, failed: 0 });
    expect(db.applied).toHaveLength(2);
    expect(notices).toHaveLength(1);
  });

  it("skips a scan the webhook already recorded, whether known by its key or by the history", async () => {
    notices.length = 0;
    const byKey = memoryDb();
    expect(await recoverOrderTracking(byKey as never, ORDER, track([ARRIVE]), memoryStore([webhookEventKey(ORDER.tracking_number, ORDER.id, ARRIVE)]))).toEqual({ applied: 0, known: 1, failed: 0 });
    const byHistory = memoryDb([{ tracking_status: "TRANSIT", scan_a: "2026-12-15T15:25:00-05:00", scan_b: null }]);
    expect(await recoverOrderTracking(byHistory as never, ORDER, track([ARRIVE]), memoryStore())).toEqual({ applied: 0, known: 1, failed: 0 });
    expect(byKey.applied).toHaveLength(0); expect(byHistory.applied).toHaveLength(0); expect(notices).toHaveLength(0);
  });

  it("a delivery is passed on once as delivered, so the four-hour wait starts once", async () => {
    const db = memoryDb(), store = memoryStore();
    const delivered = scan("DELIVERED", "2026-12-16T15:00:00Z", "Delivered, front door");
    await recoverOrderTracking(db as never, ORDER, track([ARRIVE, delivered]), store);
    await recoverOrderTracking(db as never, ORDER, track([ARRIVE, delivered]), store);
    expect(db.applied.filter((a) => a.status === "delivered")).toHaveLength(1);
  });

  it("a failed update stays retryable and stops the order's replay so scans stay in order", async () => {
    const store = memoryStore();
    expect(await recoverOrderTracking(memoryDb([], { failRpc: true }) as never, ORDER, track([ARRIVE, DEPART]), store)).toEqual({ applied: 0, known: 0, failed: 1 });
    expect([...store.keys.values()]).toEqual([]);
  });

  it("does not read carrier history without the live carrier key", async () => {
    const read = vi.fn();
    const db = { from: () => ({ select: () => ({ not: () => ({ in: () => ({ eq: () => ({ gte: () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: [ORDER], error: null }) }) }) }) }) }) }) }) }) };
    const r = await runTrackingRecovery(db as never, { SHIPPO_API_KEY: "shippo_test_x", SUPABASE_URL: "https://abc.supabase.co" });
    expect(r.skipped).toBeTruthy(); expect(r.checked).toBe(0); expect(r.inFlight).toBe(1); expect(read).not.toHaveBeenCalled();
  });

  it("visits every parcel in turn and treats one moment written two ways as one scan", () => {
    const seen = new Set<number>();
    for (let slot = 0; slot < 5; slot++) { const w = recoveryWindow(90, slot * 300_000); for (let i = 0; i < w.count; i++) seen.add((w.from + i) % 90); }
    expect(seen.size).toBe(90);
    expect(scanId("TRANSIT", "2026-12-15T20:25:00Z")).toBe(scanId("TRANSIT", "2026-12-15T15:25:00-05:00"));
  });
});
