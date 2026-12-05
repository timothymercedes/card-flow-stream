// The carrier webhook is the only path that records delivery for a tracked order. It must refuse unsigned
// posts, accept Shippo's documented signature, route scans by order id, and ignore scans for a replaced number.
import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ order: null as any, rpc: [] as any[], inserts: [] as any[] }));
vi.mock("@/integrations/supabase/client.server", () => {
  const q = (table: string): any => {
    const api: any = {
      select: () => api, eq: () => api,
      maybeSingle: async () => ({ data: table === "orders" ? db.order : null, error: null }),
      insert: async (row: any) => { db.inserts.push({ table, row }); return { error: null }; },
    };
    return api;
  };
  return { supabaseAdmin: { from: q, rpc: async (name: string, args: any) => { db.rpc.push({ name, args }); return { error: null }; } } };
});

const ORDER = "22222222-2222-4222-8222-222222222222";
const SECRET = "shippo-fixture-secret";
const body = (tn: string, status = "DELIVERED") => JSON.stringify({ event: "track_updated", data: { tracking_number: tn, metadata: ORDER, tracking_status: { status, status_date: "2026-12-05T10:00:00Z", status_details: "Delivered" } } });
const signed = (raw: string) => { const t = "1764928800"; return `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex")}`; };

async function post(raw: string, headers: Record<string, string> = {}, url = "https://x.test/api/public/hooks/shippo-tracking") {
  const mod: any = await import("@/routes/api/public/hooks/shippo-tracking");
  return mod.Route.options.server.handlers.POST({ request: new Request(url, { method: "POST", body: raw, headers }) });
}

describe("carrier webhook for seller-typed tracking numbers", () => {
  beforeEach(() => { db.order = { first_scan_at: null, tracking_number: "9400111899223817426912" }; db.rpc = []; db.inserts = []; process.env.SHIPPO_WEBHOOK_SECRET = SECRET; delete process.env.SHIPPO_WEBHOOK_TOKEN; });
  afterEach(() => { delete process.env.SHIPPO_WEBHOOK_SECRET; });

  it("refuses an unsigned post and records nothing", async () => {
    const res = await post(body("9400111899223817426912"));
    expect(res.status).toBe(401);
    expect(db.rpc).toHaveLength(0);
  });
  it("records carrier delivery for the order named in the metadata", async () => {
    const raw = body("9400111899223817426912");
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(res.status).toBe(200);
    expect(db.rpc).toEqual([expect.objectContaining({ name: "set_order_shipping_status", args: expect.objectContaining({ _order_id: ORDER, _status: "delivered", _source: "shippo_webhook" }) })]);
  });
  it("ignores scans for a number the seller has since replaced", async () => {
    db.order = { first_scan_at: null, tracking_number: "1Z999AA10123456784" };
    const raw = body("9400111899223817426912");
    const res = await post(raw, { "Shippo-Auth-Signature": signed(raw) });
    expect(await res.json()).toMatchObject({ ignored: "stale label" });
    expect(db.rpc).toHaveLength(0);
  });
  it("accepts the self-serve URL token when one is configured", async () => {
    delete process.env.SHIPPO_WEBHOOK_SECRET; process.env.SHIPPO_WEBHOOK_TOKEN = "url-token-fixture";
    const ok = await post(body("9400111899223817426912", "TRANSIT"), {}, "https://x.test/api/public/hooks/shippo-tracking?token=url-token-fixture");
    expect(ok.status).toBe(200);
    const bad = await post(body("9400111899223817426912", "TRANSIT"), {}, "https://x.test/api/public/hooks/shippo-tracking?token=wrong");
    expect(bad.status).toBe(401);
  });
});
