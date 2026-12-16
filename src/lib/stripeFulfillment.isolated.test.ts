import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import type { Database } from "@/integrations/supabase/types";

// Run only through scripts/verify-marketplace-accounting.sh. No HTTP test bypass,
// no hosted credentials/client, and no network outside the sandbox loopback.
vi.mock("@/integrations/supabase/client.server", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) throw new Error("Missing isolated test credentials");
  return { supabaseAdmin: createClient("http://127.0.0.1:8001", key, { auth: { persistSession: false } }) };
});

const orderId = (n: number) => `aaaa1122-0000-4000-8000-${String(n).padStart(12, "0")}`;
const buyer = "aaaa1122-1111-4000-8000-000000000001";
const seller = "aaaa1122-1111-4000-8000-000000000002";

describe.skipIf(process.env["RUN_ISOLATED_FULFILLMENT"] !== "1")("isolated atomic Marketplace accounting", () => {
  let db: SupabaseClient<Database>;
  let processEvent: typeof import("./stripeWebhook.server").processStripeEvent;
  let verify: typeof import("./paymentClients.server").verifyManagedStripeEvent;
  let stripe: Stripe;
  let secret: string;
  const seen: string[] = [];

  beforeAll(async () => {
    const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    const signingSecret = process.env["PAYMENTS_SANDBOX_WEBHOOK_SECRET"];
    if (!key || !signingSecret) throw new Error("Missing isolated test credentials");
    secret = signingSecret;
    const nativeFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!["http://127.0.0.1:8001", "http://localhost:8080"].includes(url.origin)) throw new Error("Non-loopback network blocked");
      seen.push(url.origin);
      return nativeFetch(input, init);
    });
    db = createClient<Database>("http://127.0.0.1:8001", key, { auth: { persistSession: false } });
    const utility = await import("./paymentClients.server");
    verify = utility.verifyManagedStripeEvent;
    stripe = utility.createStripeClient("sandbox"); // Local signature generation only; no Stripe API calls.
    processEvent = (await import("./stripeWebhook.server")).processStripeEvent;
  });
  afterAll(() => vi.unstubAllGlobals());

  const event = (n: number, label: string, amount = 2753, ids = [orderId(n)]) => ({
    id: label === "primary" ? "evt_isolated_remaining_fulfillment" : `evt_isolated_accounting_${label}`,
    object: "event", type: "payment_intent.succeeded", livemode: false,
    created: Math.floor(Date.now() / 1000), data: { object: {
      id: label === "primary" ? "pi_isolated_remaining_fulfillment" : `pi_isolated_accounting_${label}`,
      object: "payment_intent", status: "succeeded", amount,
      latest_charge: `ch_isolated_accounting_${label}`,
      metadata: { order_id: ids[0], order_ids: ids.join(","), buyer_id: buyer, seller_id: seller,
        platform_fee_cents: label === "group" ? "123" : "0", commission_cents: "100", intl_fee_cents: "0" },
    } },
  });
  const request = (payload: ReturnType<typeof event>, forged = false) => {
    const body = JSON.stringify(payload);
    const signature = forged ? `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}` : stripe.webhooks.generateTestHeaderString({ payload: body, secret });
    return new Request("http://localhost:8080/api/public/payments/webhook?env=sandbox", { method: "POST", headers: { "stripe-signature": signature, "content-type": "application/json" }, body });
  };
  const deliver = async (payload: ReturnType<typeof event>) => {
    const verified = await verify(request(payload), "sandbox");
    // Controlled adapter AFTER genuine signature verification. Only the test
    // copy enters live-only fulfillment, with the injected loopback client.
    return processEvent({ ...verified, livemode: true });
  };
  const read = async (n: number) => {
    const { data, error } = await db.from("orders").select("*").eq("id", orderId(n)).single();
    if (error) throw error;
    return data;
  };
  const ledger = async (n: number) => {
    const { data, error } = await db.from("platform_revenue").select("*").eq("order_id", orderId(n)).order("kind");
    if (error) throw error;
    return data;
  };
  const count = async (table: "orders" | "processed_webhook_events", column: string, value: string) => {
    const { count: valueCount, error } = await db.from(table).select("*", { count: "exact", head: true }).eq(column, value);
    if (error) throw error;
    return valueCount;
  };
  const paidAudits = async (n: number) => {
    const { count: value, error } = await db.from("audit_logs").select("id", { count: "exact", head: true }).eq("target_id", orderId(n)).eq("action", "order_payment_paid");
    if (error) throw error;
    return value;
  };
  const expectedLedger = [["marketplace_commission", 100], ["sales_tax_collected", 144]];
  const values = (rows: Awaited<ReturnType<typeof ledger>>) => rows.map(row => [row.kind, Number(row.amount_cents)]);

  it("preserves enum categories and enforces order traceability for restored shipping_margin", async () => {
    // Generated types are refreshed by the migration workflow; this draft's
    // local database already contains the restored enum label.
    const { error } = await db.from("platform_revenue").insert({ kind: "shipping_margin" as any, amount_cents: 1 });
    expect(error?.message).toContain("requires order_id");
    expect(error?.code).not.toBe("22P02");
    const sentinel = await db.from("platform_revenue").select("amount_cents,kind").eq("stripe_event_id", "evt_isolated_accounting_sentinel").single();
    expect(sentinel.error).toBeNull();
    expect(sentinel.data).toEqual({ kind: "adjustment", amount_cents: 7 });
  });

  it("keeps the real sandbox guard unchanged and rejects forged signatures with HTTP 400", async () => {
    const initial = await read(1);
    const payload = event(1, "primary");
    expect(await (await processEvent(await verify(request(payload), "sandbox"))).json()).toEqual({ received: true, test: true });
    const normal = await fetch(request(payload));
    expect(await normal.json()).toEqual({ received: true, test: true });
    await expect(verify(request(payload, true), "sandbox")).rejects.toThrow();
    expect((await fetch(request(payload, true))).status).toBe(400);
    expect(await read(1)).toEqual(initial);
    expect(await ledger(1)).toEqual([]);
  }, 30000);

  it("replays the signed event: one paid transition and exact commission/tax ledger", async () => {
    const control = await read(2);
    expect((await deliver(event(1, "primary"))).status).toBe(200);
    const paid = await read(1);
    expect(paid.payment_status).toBe("paid");
    expect(paid.stripe_payment_intent_id).toBe("pi_isolated_remaining_fulfillment");
    expect(paid.paid_at).not.toBeNull();
    expect(paid.platform_fee_cents).toBe(0);
    expect(paid.buyer_processing_fee_cents).toBe(110);
    expect(paid.final_charged_total_cents).toBe(2753);
    expect(1999 + 500 + 144 + 110).toBe(paid.final_charged_total_cents);
    expect(Math.round((Number(paid.commission_amount) + Number(paid.seller_payout_amount)) * 100)).toBe(1999);
    expect(values(await ledger(1))).toEqual(expectedLedger);
    expect(await paidAudits(1)).toBe(1);
    expect(await count("processed_webhook_events", "event_id", "evt_isolated_remaining_fulfillment")).toBe(1);
    expect(await read(2)).toEqual(control);
  });

  it("serializes concurrent duplicates and deduplicates a different event for the same intent", async () => {
    const paid = await read(1);
    const entries = await ledger(1);
    const payload = event(1, "primary");
    const responses = await Promise.all([deliver(payload), deliver(payload), deliver({ ...payload, id: "evt_isolated_accounting_other_delivery" })]);
    for (const response of responses) expect(await response.json()).toEqual({ received: true, duplicate: true });
    expect(await read(1)).toEqual(paid);
    expect(await ledger(1)).toEqual(entries);
    expect(await paidAudits(1)).toBe(1);
  });

  it("rolls back an actual failed second ledger INSERT and recovers on the same signed event", async () => {
    const initial = await read(3);
    // Seeded tax-key collision causes a real unique-constraint write failure,
    // after commission was inserted inside the same transaction.
    expect((await deliver(event(3, "failure"))).status).toBe(500);
    expect(await read(3)).toEqual(initial);
    expect(await ledger(3)).toEqual([]);
    expect(await paidAudits(3)).toBe(0);
    expect(await count("processed_webhook_events", "event_id", "evt_isolated_accounting_failure")).toBe(0);
    const { error } = await db.from("platform_revenue").delete().eq("stripe_event_id", `marketplace:pi_isolated_accounting_failure:sales_tax_collected:${orderId(3)}`);
    expect(error).toBeNull();
    expect((await deliver(event(3, "failure"))).status).toBe(200);
    const paid = await read(3);
    expect(paid.payment_status).toBe("paid");
    expect(values(await ledger(3))).toEqual(expectedLedger);
    expect(await paidAudits(3)).toBe(1);
    expect(await (await deliver(event(3, "failure"))).json()).toEqual({ received: true, duplicate: true });
    expect(await read(3)).toEqual(paid);
    expect(values(await ledger(3))).toEqual(expectedLedger);
  });

  it("repairs older paid orders with a preexisting event marker and partial ledger", async () => {
    const initial = await read(4);
    expect(initial.payment_status).toBe("paid");
    expect(values(await ledger(4))).toEqual([["marketplace_commission", 100]]);
    expect((await deliver(event(4, "legacy"))).status).toBe(200);
    expect(await read(4)).toEqual(initial);
    expect(values(await ledger(4))).toEqual(expectedLedger);
    expect(await paidAudits(4)).toBe(0); // Already paid: no second transition.
    expect(await (await deliver(event(4, "legacy"))).json()).toEqual({ received: true, duplicate: true });
    expect(values(await ledger(4))).toEqual(expectedLedger);
  });

  it("preserves grouped $20 checkout: one 123-cent platform fee and separate 95-cent processing", async () => {
    const payload = event(5, "group", 2218, [orderId(5), orderId(6)]);
    expect((await deliver(payload)).status).toBe(200);
    const first = await read(5);
    const second = await read(6);
    expect([first.payment_status, second.payment_status]).toEqual(["paid", "paid"]);
    expect(Number(first.platform_fee_cents) + Number(second.platform_fee_cents)).toBe(123);
    expect(Number(first.buyer_processing_fee_cents) + Number(second.buyer_processing_fee_cents)).toBe(95);
    expect(first.final_charged_total_cents + second.final_charged_total_cents).toBe(2218);
    expect(values(await ledger(5))).toEqual([["marketplace_commission", 50]]);
    expect(values(await ledger(6))).toEqual([["marketplace_commission", 50]]);
    expect(await (await deliver(payload)).json()).toEqual({ received: true, duplicate: true });
    expect([await paidAudits(5), await paidAudits(6)]).toEqual([1, 1]);
  });

  it("rejects amount mismatch without altering paid orders or their ledger", async () => {
    const paid = await read(1);
    const entries = await ledger(1);
    expect((await deliver({ ...event(1, "primary", 2754), id: "evt_isolated_accounting_wrong_amount" })).status).toBe(500);
    expect(await read(1)).toEqual(paid);
    expect(await ledger(1)).toEqual(entries);
    expect(await count("processed_webhook_events", "event_id", "evt_isolated_accounting_wrong_amount")).toBe(0);
  });

  it("denies anonymous and ordinary-user access to privileged fulfillment; all traffic remains local", async () => {
    const anonKey = process.env["SUPABASE_ANON_KEY"];
    if (!anonKey) throw new Error("Missing isolated anon key");
    const client = createClient("http://127.0.0.1:8001", anonKey, { auth: { persistSession: false } });
    const args = { _event_id: "evt_isolated_accounting_denied", _event_type: "payment_intent.succeeded", _pi: "pi_isolated_remaining_fulfillment", _charge: "ch_isolated_accounting_primary", _order_ids: [orderId(1)], _buyer: buyer, _seller: seller, _amount_cents: 2753 };
    expect((await client.rpc("fulfill_marketplace_payment_atomic", args)).error?.code).toBe("42501");
    const { error } = await client.auth.signInWithPassword({ email: "accounting-buyer@example.com", password: "DraftOnly-Accounting-2026!" });
    expect(error).toBeNull();
    expect((await client.rpc("fulfill_marketplace_payment_atomic", args)).error?.code).toBe("42501");
    await client.auth.signOut({ scope: "local" });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(origin => ["http://127.0.0.1:8001", "http://localhost:8080"].includes(origin))).toBe(true);
    expect(await count("orders", "buyer_id", buyer)).toBe(6);
    const sentinel = await db.from("platform_revenue").select("amount_cents,kind").eq("stripe_event_id", "evt_isolated_accounting_sentinel").single();
    expect(sentinel.error).toBeNull();
    expect(sentinel.data).toEqual({ kind: "adjustment", amount_cents: 7 });
  });
});
