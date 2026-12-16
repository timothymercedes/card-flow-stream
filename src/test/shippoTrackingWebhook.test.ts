// Signed carrier events may update delivery; Shippo's TEST/sample events must never do so.
import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ order: null as any, rpc: [] as any[], inserts: [] as any[], deletes: [] as any[], claimed: new Set<string>(), events: new Map<string, any>() }));
vi.mock("@/integrations/supabase/client.server", () => {
  const q = (table: string): any => {
    const f: Record<string, any> = {}; let patch: any = null;
    const run = () => {
      if (table !== "shippo_webhook_events" || !patch) return { data: [], error: null };
      const row = db.events.get(f["event_key"]);
      if (!row || (f["processed_at"] === null && row.processed_at) || (f["claimed_at<"] && !(row.claimed_at < f["claimed_at<"]))) return { data: [], error: null };
      Object.assign(row, patch);
      return { data: [{ event_key: f["event_key"] }], error: null };
    };
    const api: any = {
      select: () => api, eq: (c: string, v: any) => { f[c] = v; return api; }, is: (c: string, v: any) => { f[c] = v; return api; }, lt: (c: string, v: any) => { f[`${c}<`] = v; return api; },
      update: (p: any) => { patch = p; return api; },
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
      maybeSingle: async () => ({ data: table === "orders" ? db.order : table === "shippo_webhook_events" ? db.events.get(f["event_key"]) ?? null : null, error: null }),
      insert: async (row: any) => {
        if (table === "shippo_webhook_events") {
          if (db.claimed.has(row.event_key)) return { error: { code: "23505", message: "duplicate" } };
          db.claimed.add(row.event_key);
          db.events.set(row.event_key, { ...row, claimed_at: new Date().toISOString(), attempts: 1 });
        }
        db.inserts.push({ table, row });
        return { error: null };
      },
      delete: () => api,
    };
    return api;
  };
  return { supabaseAdmin: { from: q, rpc: async (name: string, args: any) => { db.rpc.push({ name, args }); return { error: null }; } } };
});

const ORDER = "22222222-2222-4222-8222-222222222222";
const SECRET = "shippo-fixture-secret";
const TRACKING = "9400111899223817426912";
const body = (tn: string, status = "DELIVERED", test = false) => JSON.stringify({ event: "track_updated", test, data: { tracking_number: tn, metadata: ORDER, tracking_status: { status, status_date: "2026-12-05T10:00:00Z", status_details: test ? "Simulated" : "Delivered" } } });
const signed = (raw: string) => { const t = "1764928800"; return `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex")}`; };

async function post(raw: string, headers: Record<string, string> = {}, url = "https://x.test/api/public/hooks/shippo-tracking") {
  const mod: any = await import("@/routes/api/public/hooks/shippo-tracking");
  return mod.Route.options.server.handlers.POST({ request: new Request(url, { method: "POST", body: raw, headers }) });
}

describe("carrier webhook for seller-typed tracking numbers", () => {
  beforeEach(() => {
    db.order = { first_scan_at: null, tracking_number: TRACKING };
    db.rpc = []; db.inserts = []; db.deletes = []; db.claimed = new Set<string>(); db.events = new Map();
    process.env.SHIPPO_WEBHOOK_SECRET = SECRET;
    delete process.env.SHIPPO_WEBHOOK_TOKEN;
    delete process.env.SHIPPO_API_KEY;
  });
  afterEach(() => { delete process.env.SHIPPO_WEBHOOK_SECRET; delete process.env.SHIPPO_WEBHOOK_TOKEN; delete process.env.SHIPPO_API_KEY; });

  it("refuses an unsigned post and records nothing", async () => {
    const res = await post(body(TRACKING));
    expect(res.status).toBe(401);
    expect(db.rpc).toHaveLength(0);
    expect(db.inserts).toHaveLength(0);
  });
  it("records a non-test carrier delivery for the order named in the metadata", async () => {
    const raw = body(TRACKING);
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(res.status).toBe(200);
    expect(db.rpc).toEqual([expect.objectContaining({ name: "set_order_shipping_status", args: expect.objectContaining({ _order_id: ORDER, _status: "delivered", _source: "shippo_webhook" }) })]);
  });
  it("records a Shippo TEST delivery only as a simulation, never as payout evidence", async () => {
    const raw = body(TRACKING, "DELIVERED", true);
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ ok: true, simulated: true, deliveryEvidence: false });
    expect(db.rpc).toHaveLength(0);
    const history = db.inserts.find((x) => x.table === "shipment_events");
    expect(history.row).toMatchObject({ order_id: ORDER, source: "shippo_simulation", tracking_status: "DELIVERED" });
    expect(history.row).not.toHaveProperty("shipping_status");
    expect(history.row.message).toContain("not carrier delivery or payout evidence");
  });
  it("claims the event before processing so an exact replay cannot repeat delivery effects", async () => {
    const raw = body(TRACKING);
    const first = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    const second = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(first.status).toBe(200);
    expect(await second.json()).toMatchObject({ ok: true, duplicate: true });
    expect(db.rpc).toHaveLength(1);
    expect(db.inserts.filter((x) => x.table === "shippo_webhook_events")).toHaveLength(1);
  });
  it("forces every callback to simulation while the isolated project uses a TEST key", async () => {
    process.env.SHIPPO_API_KEY = "shippo_test_fixture";
    const raw = body(TRACKING, "DELIVERED", false);
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ simulated: true, deliveryEvidence: false });
    expect(db.rpc).toHaveLength(0);
    expect(db.inserts.find((x) => x.table === "shipment_events")?.row).toMatchObject({ source: "shippo_simulation" });
  });
  it("persists a provider TEST sample without an order for receipt and replay verification only", async () => {
    db.order = null;
    const raw = JSON.stringify({ event: "track_updated", test: true, data: { tracking_number: "SHIPPO_DELIVERED", metadata: "Order 000123", tracking_status: { status: "DELIVERED", status_date: "2026-12-05T10:00:00Z", status_details: "Simulated" } } });
    const first = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    const second = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await first.json()).toMatchObject({ simulated: true, deliveryEvidence: false, ignored: "order not found" });
    expect(await second.json()).toMatchObject({ duplicate: true, simulated: true, deliveryEvidence: false });
    expect(db.rpc).toHaveLength(0);
    expect(db.inserts.filter((x) => x.table === "shippo_webhook_events")).toHaveLength(1);
    expect(db.inserts.filter((x) => x.table === "shipment_events")).toHaveLength(0);
  });
  it("distinguishes a later genuine carrier event from an otherwise identical simulation", async () => {
    const simulated = body(TRACKING, "DELIVERED", true);
    const genuine = body(TRACKING, "DELIVERED", false);
    await post(simulated, { "Shippo-Auth-Signature": signed(simulated) });
    await post(genuine, { "Shippo-Auth-Signature": signed(genuine) });
    expect(db.rpc).toHaveLength(1);
  });
  it("ignores non-tracking provider events", async () => {
    const raw = JSON.stringify({ event: "transaction_updated", test: false, data: { tracking_number: TRACKING, metadata: ORDER, tracking_status: { status: "DELIVERED" } } });
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ ignored: "not a tracking event" });
    expect(db.rpc).toHaveLength(0);
    expect(db.inserts).toHaveLength(0);
  });
  it("ignores scans for a number the seller has since replaced", async () => {
    db.order = { first_scan_at: null, tracking_number: "1Z999AA10123456784" };
    const raw = body(TRACKING);
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ ignored: "stale label" });
    expect(db.rpc).toHaveLength(0);
  });
  it("ignores callbacks for a refunded label whose tracking was cleared", async () => {
    db.order = { first_scan_at: null, tracking_number: null };
    const raw = body(TRACKING);
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ ignored: "stale label" });
    expect(db.rpc).toHaveLength(0);
  });
  it("accepts the self-serve URL token when one is configured", async () => {
    delete process.env.SHIPPO_WEBHOOK_SECRET; process.env.SHIPPO_WEBHOOK_TOKEN = "url-token-fixture";
    const ok = await post(body(TRACKING, "TRANSIT"), {}, "https://x.test/api/public/hooks/shippo-tracking?token=url-token-fixture");
    expect(ok.status).toBe(200);
    const bad = await post(body(TRACKING, "TRANSIT"), {}, "https://x.test/api/public/hooks/shippo-tracking?token=wrong");
    expect(bad.status).toBe(401);
  });
});
