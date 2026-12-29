// An order auto-cancelled for a missed shipping deadline is cancelled once:
// later runs must not cancel it again or repeat the notices.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Order = Record<string, unknown> & { id: string; status: string | null };
const db = vi.hoisted(() => ({ orders: [] as any[], inserts: [] as { table: string; rows: any[] }[], sweeps: 0 }));

vi.mock("@/integrations/supabase/client.server", () => {
  const notCancelled = (o: Order) => o.status !== "cancelled";
  function query(table: string) {
    let mode: "select" | "update" = "select";
    let patch: Record<string, unknown> = {};
    let id: string | null = null;
    let excludeCancelled = false;
    const run = () => {
      if (table !== "orders") return { data: [], error: null };
      let rows = db.orders.filter((o) => (id ? o.id === id : true));
      if (excludeCancelled) rows = rows.filter(notCancelled);
      if (mode === "update") rows.forEach((o) => Object.assign(o, patch));
      return { data: rows.map((o) => ({ ...o })), error: null };
    };
    const q: any = {
      select: () => q,
      in: () => q,
      not: () => q,
      limit: () => q,
      eq: (col: string, value: string) => { if (col === "id") id = value; return q; },
      or: (expr: string) => { if (expr.includes("status.neq.cancelled")) excludeCancelled = true; return q; },
      update: (p: Record<string, unknown>) => { mode = "update"; patch = p; return q; },
      // run-history rows are monitoring, not a cancellation or notice
      insert: (rows: any) => { if (table !== "scheduled_job_runs") db.inserts.push({ table, rows: Array.isArray(rows) ? rows : [rows] }); return Promise.resolve({ data: null, error: null }); },
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return q;
  }
  return { supabaseAdmin: { from: query, rpc: async (name: string) => { if (name === "order_exceptions_sweep") db.sweeps++; return { data: { opened: 0, closed: 0 }, error: null }; } } };
});
vi.mock("@/lib/shippingMargin.server", () => ({ syncPendingLabelRefunds: async () => null }));
vi.mock("@/lib/shippoClient.server", () => ({ getShippoRefund: async () => null }));

async function runJob() {
  const mod: any = await import("../routes/api/public/hooks/shipping-reminders.ts");
  const request = new Request("https://example.invalid/api/public/hooks/shipping-reminders", {
    method: "POST", headers: { authorization: "Bearer managed-fixture" }, body: "{}",
  });
  const res: Response = await mod.Route.options.server.handlers.POST({ request, params: {}, context: {} });
  return res.json();
}

beforeAll(() => { process.env["LOVABLE_CRON_SECRET"] = "managed-fixture"; });
beforeEach(() => {
  db.inserts = []; db.sweeps = 0;
  db.orders = [{
    id: "order-1", seller_id: "seller", buyer_id: "buyer", title: "Card", status: "paid",
    payment_status: "paid", shipping_status: "pending_shipment", is_late_shipment: true,
    ship_reminder_count: 3, last_ship_reminder_at: null,
    shipping_due_at: new Date(Date.now() - 80 * 3_600_000).toISOString(),
  }];
});

describe("shipping-reminders auto-cancel", () => {
  it("cancels an order 72h past its deadline once, and later runs do nothing", async () => {
    const first = await runJob();
    expect(first.auto_cancelled).toBe(1);
    expect(db.orders[0].status).toBe("cancelled");
    const afterFirst = db.inserts.length;
    // A member cancellation request needs a requesting member, so the job's earlier row could never be saved in the
    // real database; the cancellation is on the order and the unpaid refund becomes a staff case instead.
    expect(db.inserts.filter((i) => i.table === "order_cancellations")).toHaveLength(0);
    expect(db.sweeps).toBe(1);
    expect(db.inserts.filter((i) => i.table === "notifications").flatMap((i) => i.rows)).toHaveLength(2);

    const second = await runJob();
    expect(second.auto_cancelled).toBe(0);
    expect(db.inserts.length).toBe(afterFirst);
  });

  it("does not record or notify when another run cancelled the order first", async () => {
    // The order was read as open, then cancelled elsewhere before this run's update.
    const stale = { ...db.orders[0] };
    db.orders[0].status = "cancelled";
    const mod: any = await import("@/integrations/supabase/client.server");
    const realFrom = mod.supabaseAdmin.from;
    let first = true;
    mod.supabaseAdmin.from = (table: string) => {
      if (table === "orders" && first) {
        first = false;
        const q: any = { select: () => q, in: () => q, eq: () => q, not: () => q, or: () => q, limit: () => q,
          then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [stale], error: null }).then(r) };
        return q;
      }
      return realFrom(table);
    };
    try {
      const out = await runJob();
      expect(out.auto_cancelled).toBe(0);
      expect(db.inserts).toHaveLength(0);
    } finally { mod.supabaseAdmin.from = realFrom; }
  });

  it("never tells the buyer a refund already happened", async () => {
    await runJob();
    const bodies = db.inserts.filter((i) => i.table === "notifications").flatMap((i) => i.rows).map((r) => String(r.body));
    expect(bodies.some((b) => /and refunded/i.test(b))).toBe(false);
  });

  it("sends the seller a reminder the database accepts and counts it only once saved", async () => {
    db.orders[0] = { ...db.orders[0], status: "pending", is_late_shipment: false, ship_reminder_count: 0, shipping_due_at: new Date(Date.now() + 10 * 3_600_000).toISOString() };
    const out = await runJob();
    const notices = db.inserts.filter((i) => i.table === "notifications").flatMap((i) => i.rows);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ user_id: "seller", type: "shipping" });
    expect(out.reminders_sent).toBe(1);
    expect(db.orders[0].ship_reminder_count).toBe(1);
    expect(out.auto_cancelled).toBe(0);
  });
});
