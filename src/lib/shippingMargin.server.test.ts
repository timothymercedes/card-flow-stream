import { afterEach, describe, expect, it, vi } from "vitest";
import { recordLabelPurchase, recordLabelRefund, syncPendingLabelRefunds } from "./shippingMargin.server";
// Seller-owed postage has its own tests (src/test/sellerPostage.test.ts); here it is a stand-in so these steps are checked alone.
vi.mock("@/lib/sellerPostage.server", () => ({ chargePackagePostage: async () => "skipped", sellerPostageRefunded: async () => undefined, collectSellerPostage: async () => 0 }));
vi.mock("./sellerPostage.server", () => ({ chargePackagePostage: async () => "skipped", sellerPostageRefunded: async () => undefined, collectSellerPostage: async () => 0 }));

function fakeDb(rpcResult: { data?: unknown; error?: unknown }, pending: any[] = []) {
  const rpcCalls: Array<{ fn: string; args: any }> = [];
  const alerts: any[] = []; const orderUpdates: any[] = [];
  const db = {
    rpcCalls, alerts, orderUpdates,
    rpc: async (fn: string, args: any) => { rpcCalls.push({ fn, args }); return { data: rpcResult.data ?? null, error: rpcResult.error ?? null }; },
    from: (table: string) => {
      if (table === "financial_integrity_alerts") return { insert: async (row: any) => { alerts.push(row); return { error: null }; } };
      if (table === "orders") { const q: any = { update: (v: any) => { orderUpdates.push(v); return q; }, eq: () => q, is: () => Promise.resolve({error:null}), in: async () => ({ error: null }) }; return q; }
      const q: any = { select: () => q, eq: () => q, not: () => q, limit: async () => ({ data: pending, error: null }) };
      return q;
    },
  };
  return db;
}
const label = { orderId: "o1", transactionId: "tx1", costCents: 500, carrier: "USPS", service: "Ground Advantage" };
afterEach(() => { vi.unstubAllEnvs(); });

describe("recording label costs", () => {
  it("a live label is recorded as real money, a test-mode label as test", async () => {
    vi.stubEnv("SHIPPO_API_KEY", "shippo_live_x");
    const live = fakeDb({ data: "recorded" });
    expect(await recordLabelPurchase(live, label)).toMatchObject({ recorded: true });
    expect(live.rpcCalls[0]?.args).toMatchObject({ _environment: "production", _cost_cents: 500, _transaction_id: "tx1" });
    vi.stubEnv("SHIPPO_API_KEY", "shippo_test_x");
    const test = fakeDb({ data: "recorded" });
    await recordLabelPurchase(test, label);
    expect(test.rpcCalls[0]?.args._environment).toBe("test");
  });
  it("before the database change is approved nothing is recorded and no alert is raised", async () => {
    vi.stubEnv("SHIPPO_API_KEY", "shippo_test_x");
    const db = fakeDb({ error: { code: "PGRST202", message: "Could not find the function" } });
    expect(await recordLabelPurchase(db, label)).toEqual({ recorded: false, reason: "not_installed" });
    expect(db.alerts).toHaveLength(0);
  });
  it("a failed recording alerts the owner without putting the label price in the alert", async () => {
    vi.stubEnv("SHIPPO_API_KEY", "shippo_live_x");
    const db = fakeDb({ error: { code: "XX000", message: "boom" } });
    expect(await recordLabelPurchase(db, label)).toMatchObject({ recorded: false, reason: "error" });
    expect(db.alerts).toHaveLength(1);
    expect(JSON.stringify(db.alerts[0])).not.toContain("500");
    expect(db.alerts[0].details.transaction_id).toBe("tx1");
  });
  it("a label with no carrier transaction or an unknown key is never recorded as revenue", async () => {
    vi.stubEnv("SHIPPO_API_KEY", "shippo_live_x");
    const db = fakeDb({ data: "recorded" });
    expect(await recordLabelPurchase(db, { ...label, transactionId: null })).toMatchObject({ recorded: false });
    vi.stubEnv("SHIPPO_API_KEY", "mystery");
    expect(await recordLabelPurchase(db, label)).toMatchObject({ recorded: false });
    expect(db.rpcCalls).toHaveLength(0);
  });
  it("PB Store / PB Bazaar labels are reported as not tracked", async () => {
    vi.stubEnv("SHIPPO_API_KEY", "shippo_live_x");
    expect(await recordLabelPurchase(fakeDb({ data: "not_tracked" }), label)).toMatchObject({ recorded: false });
  });
});

describe("label refunds", () => {
  it("passes the carrier status through; the database decides when the cost comes back", async () => {
    const db = fakeDb({ data: "requested" });
    expect(await recordLabelRefund(db, { orderId: "o1", transactionId: "tx1", refundId: "rf1", status: "QUEUED" })).toMatchObject({ recorded: true, result: "requested" });
    expect(db.rpcCalls[0]?.args).toMatchObject({ _status: "QUEUED", _refund_id: "rf1" });
  });
  it("only confirmed or declined carrier refunds are recorded by the scheduled check", async () => {
    const db = fakeDb({ data: "confirmed" }, [
      { transaction_id: "tx1", order_id: "o1", refund_id: "rf1" },
      { transaction_id: "tx2", order_id: "o2", refund_id: "rf2" },
      { transaction_id: "tx3", order_id: "o3", refund_id: "rf3" },
    ]);
    const states: Record<string, string> = { rf1: "SUCCESS", rf2: "PENDING", rf3: "ERROR" };
    const out = await syncPendingLabelRefunds(db, async (id) => ({ status: states[id] }));
    expect(out).toMatchObject({ checked: 3, confirmed: 1, denied: 1 });
    expect(db.rpcCalls.map((c) => c.args._transaction_id)).toEqual(["tx1", "tx3"]);
  });
});
