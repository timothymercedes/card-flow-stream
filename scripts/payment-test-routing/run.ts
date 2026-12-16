// Launch readiness: proves that test payment routing uses ONLY the Owner's Stripe account in TEST mode.
// Fake money. Aborts on any non-test object. Prints identifiers and amounts, never credentials.
// Run: bun scripts/payment-test-routing/run.ts   (dev server on :8080 for the notice checks)
import Stripe from "stripe";
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createStripeClient, getTestStripe, getStripe } from "../../src/lib/paymentClients.server";
import { PLATFORM_ACCOUNT_ID, assertTestObject } from "../../src/lib/paymentMode";

const results: { name: string; status: "PASS" | "FAIL" | "BLOCKED"; detail: string }[] = [];
const run = Date.now().toString(36);
const md = { purpose: "launch_readiness_test", run };
async function step(name: string, fn: () => Promise<string>) {
  try { const d = await fn(); results.push({ name, status: d.startsWith("BLOCKED") ? "BLOCKED" : "PASS", detail: d }); }
  catch (e) { results.push({ name, status: "FAIL", detail: (e as Error).message.slice(0, 220) }); }
  const r = results.at(-1)!; console.log(`${r.status} ${r.name} — ${r.detail}`);
}
const refuses = async (fn: () => unknown | Promise<unknown>) => { try { await fn(); } catch (e) { return (e as Error).message.slice(0, 120); } throw new Error("expected a refusal, but it went through"); };
const withEnv = async <T,>(k: string, v: string | undefined, fn: () => Promise<T>) => { const old = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; try { return await fn(); } finally { if (old === undefined) delete process.env[k]; else process.env[k] = old; } };

const s = createStripeClient("sandbox");
const legacy = getTestStripe();

await step("checkout test client is the Owner's account in test mode", async () => {
  const a = await s.accounts.retrieve(); if (a.id !== PLATFORM_ACCOUNT_ID) throw new Error("wrong account");
  const b = await s.balance.retrieve(); assertTestObject(b);
  return `account …${a.id.slice(-4)}, livemode=${b.livemode}`;
});
await step("real checkout client refuses outside the published site, before any request", async () => `refused: ${await refuses(() => createStripeClient("live"))}`);
await step("saved-card/refund client refuses when the environment cannot be determined", async () => `refused: ${await refuses(() => getStripe())}`);
await step("a real key placed in the test setting is refused before any request", async () => {
  let calls = 0; const f = globalThis.fetch; globalThis.fetch = ((...a: Parameters<typeof fetch>) => { calls++; return f(...a); }) as typeof fetch;
  try { const m = await withEnv("STRIPE_TEST_SECRET_KEY", "sk_live_" + "x".repeat(24), async () => refuses(() => createStripeClient("sandbox"))); if (calls) throw new Error("a request was sent"); return `refused with 0 requests: ${m}`; }
  finally { globalThis.fetch = f; }
});
await step("a test key of an unknown account is refused: only the identity read is sent, never the payment request", async () => {
  const seen: string[] = []; const f = globalThis.fetch; globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => { seen.push(String(input instanceof Request ? input.url : input)); return f(input, init); }) as typeof fetch;
  try {
    const m = await withEnv("STRIPE_TEST_SECRET_KEY", "sk_test_" + "x".repeat(24), async () => {
      // A separate module instance so the confirmed client above is not reused.
      const mod = await import("../../src/lib/paymentClients.server.ts?unknown-account");
      return refuses(() => mod.createStripeClient("sandbox").customers.create({ metadata: md }));
    });
    if (seen.some((u) => !u.endsWith("/v1/account"))) throw new Error("a payment request was sent: " + seen.join(","));
    return `refused after ${seen.length} identity read(s): ${m}`;
  } finally { globalThis.fetch = f; }
});

let customer = "", pm = "", charged = "", chargeId = "";
await step("customer and saved card (setup intent) in test mode", async () => {
  const c = await legacy.customers.create({ email: `launch-${run}@example.com`, metadata: { ...md, userId: `fixture-${run}` } }); assertTestObject(c); customer = c.id;
  const si = await legacy.setupIntents.create({ customer, payment_method_types: ["card"], usage: "off_session", payment_method: "pm_card_visa", confirm: true, metadata: md });
  assertTestObject(si); if (si.status !== "succeeded") throw new Error("setup " + si.status);
  pm = String(si.payment_method);
  return `customer ${customer}, setup ${si.id} ${si.status}, card ${pm}, livemode=false`;
});
await step("off-session charge to the saved card (label / live-show charge shape), replay-safe", async () => {
  const p = { amount: 1234, currency: "usd", customer, payment_method: pm, off_session: true, confirm: true, metadata: md, description: "Launch readiness test charge" } as const;
  const a = await legacy.paymentIntents.create(p, { idempotencyKey: `lr:${run}:charge` }); assertTestObject(a);
  const b = await legacy.paymentIntents.create(p, { idempotencyKey: `lr:${run}:charge` });
  if (a.id !== b.id) throw new Error("replay created a second charge"); if (a.status !== "succeeded") throw new Error(a.status);
  charged = a.id; chargeId = String(a.latest_charge);
  return `${a.id} $12.34 succeeded; replay returned the same payment`;
});
await step("offer hold: authorize, then release without capture", async () => {
  const h = await legacy.paymentIntents.create({ amount: 2500, currency: "usd", customer, payment_method: pm, off_session: true, confirm: true, capture_method: "manual", metadata: md });
  assertTestObject(h); if (h.status !== "requires_capture") throw new Error(h.status);
  const c = await legacy.paymentIntents.cancel(h.id); if (c.status !== "canceled") throw new Error(c.status);
  return `${h.id} held $25.00 then released, nothing captured`;
});
await step("offer hold: authorize, then capture", async () => {
  const h = await legacy.paymentIntents.create({ amount: 1800, currency: "usd", customer, payment_method: pm, off_session: true, confirm: true, capture_method: "manual", metadata: md });
  const c = await legacy.paymentIntents.capture(h.id, {}, { idempotencyKey: `lr:${run}:capture` }); assertTestObject(c);
  if (c.status !== "succeeded") throw new Error(c.status); return `${h.id} captured $18.00`;
});
let seller = "";
await step("a ready test seller exists in the same account", async () => {
  const list = await legacy.accounts.list({ limit: 50 });
  const ready = list.data.filter((a) => a.charges_enabled && a.payouts_enabled && a.capabilities?.transfers === "active");
  seller = ready[0]?.id ?? ""; if (!seller) return "BLOCKED: no test seller with transfers active";
  return `${list.data.length} test sellers, ${ready.length} fully ready; using …${seller.slice(-4)}`;
});
let transfer = "";
await step("seller share: transfer from the test charge to the test seller, replay-safe", async () => {
  if (!seller) return "BLOCKED: no ready test seller";
  const p = { amount: 1000, currency: "usd", destination: seller, source_transaction: chargeId, transfer_group: `lr-${run}`, metadata: md } as const;
  const a = await legacy.transfers.create(p, { idempotencyKey: `lr:${run}:transfer` }); assertTestObject(a);
  const b = await legacy.transfers.create(p, { idempotencyKey: `lr:${run}:transfer` });
  if (a.id !== b.id) throw new Error("replay created a second transfer"); transfer = a.id;
  return `${a.id} $10.00 to …${seller.slice(-4)}; replay returned the same transfer`;
});
await step("refund order: seller share taken back first, then the buyer refunded, replay-safe", async () => {
  if (!transfer) return "BLOCKED: no transfer";
  const rev = await legacy.transfers.createReversal(transfer, { amount: 1000, metadata: md }, { idempotencyKey: `lr:${run}:reversal` });
  const r1 = await legacy.refunds.create({ payment_intent: charged, metadata: md }, { idempotencyKey: `lr:${run}:refund` });
  const r2 = await legacy.refunds.create({ payment_intent: charged, metadata: md }, { idempotencyKey: `lr:${run}:refund` });
  if (r1.id !== r2.id) throw new Error("replay created a second refund");
  const after = await legacy.paymentIntents.retrieve(charged); assertTestObject(after);
  return `reversal ${rev.id} $10.00, refund ${r1.id} $${(r1.amount / 100).toFixed(2)} ${r1.status}; replay returned the same refund`;
});
await step("seller withdrawal shape: payout on the test seller account", async () => {
  if (!seller) return "BLOCKED: no ready test seller";
  const bal = await legacy.balance.retrieve({}, { stripeAccount: seller }); assertTestObject(bal);
  const avail = bal.available.find((b) => b.currency === "usd")?.amount ?? 0;
  if (avail < 100) return `BLOCKED: test seller has $${(avail / 100).toFixed(2)} available (test transfers settle later), so no payout was attempted`;
  const po = await legacy.payouts.create({ amount: 100, currency: "usd", metadata: md }, { stripeAccount: seller }); assertTestObject(po);
  return `${po.id} $1.00 ${po.status}`;
});
await step("embedded checkout page in the same test account (then closed)", async () => {
  const cs = await s.checkout.sessions.create({ mode: "payment", ui_mode: "embedded_page", customer, return_url: "http://localhost:8080/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 999, product_data: { name: "Launch readiness test item" } } }], metadata: { ...md, userId: `fixture-${run}` }, payment_intent_data: { description: "Launch readiness test item" } });
  assertTestObject(cs); if (!cs.client_secret) throw new Error("no client secret");
  const x = await s.checkout.sessions.expire(cs.id);
  return `${cs.id} created (livemode=false), then ${x.status}`;
});
await step("an identifier from the earlier test account is not found here, and nothing falls back", async () => {
  const m = await refuses(() => s.paymentIntents.retrieve("pi_3QaaaaCqPFhfPudT0aaaaaaa"));
  return `refused: ${m}`;
});

// ---- notices: locally signed (SIMULATED delivery; Stripe cannot reach a draft) ----
const base = process.env["LR_BASE_URL"] ?? "http://localhost:8080";
const sign = (body: string, secret: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
const post = async (path: string, body: string, sig: string | null) => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(sig ? { "stripe-signature": sig } : {}) }, body }); return { status: r.status, text: (await r.text()).slice(0, 160) }; };
const evt = (type: string, object: unknown, livemode = false) => JSON.stringify({ id: `evt_lr_${run}_${type.replace(/\W/g, "")}`, object: "event", api_version: "2024-12-18.acacia", created: Math.floor(Date.now() / 1000), livemode, type, data: { object } });
// Payment notices carry the payment destination's secret (a draft-local value in .env.local unless a stored setting exists).
const localSecret = (() => { try { return /^STRIPE_TEST_PLATFORM_WEBHOOK_SECRET=(.+)$/m.exec(readFileSync(new URL("../../.env.local", import.meta.url), "utf8"))?.[1]?.trim() ?? ""; } catch { return ""; } })();
const testSecret = process.env["STRIPE_TEST_PLATFORM_WEBHOOK_SECRET"] || localSecret, managedSandbox = process.env["PAYMENTS_SANDBOX_WEBHOOK_SECRET"] ?? "", managedLive = process.env["PAYMENTS_LIVE_WEBHOOK_SECRET"] ?? "";
const T = "/api/public/stripe/test-webhook", M = "/api/public/payments/webhook";
await step("[simulated] test notice with a valid signature is accepted, and a replay gives the same answer", async () => {
  const pi = await legacy.paymentIntents.retrieve(charged); const body = evt("payment_intent.succeeded", pi);
  const a = await post(T, body, sign(body, testSecret)); const b = await post(T, body, sign(body, testSecret));
  if (a.status !== 200 || b.status !== 200 || a.text !== b.text) throw new Error(`${a.status} ${a.text} / ${b.status} ${b.text}`);
  return `200 ${a.text} (twice, identical)`;
});
await step("[simulated] wrong, missing and stale signatures are refused", async () => {
  const body = evt("payment_intent.succeeded", { id: charged });
  const w = await post(T, body, sign(body, "whsec_wrong")), n = await post(T, body, null), o = await post(T, body, sign(body, testSecret, Math.floor(Date.now() / 1000) - 3600));
  const tampered = await post(T, body.replace(charged, "pi_other"), sign(body, testSecret));
  if ([w, n, o, tampered].some((r) => r.status !== 400)) throw new Error([w, n, o, tampered].map((r) => r.status).join(","));
  return "wrong secret 400, no signature 400, one-hour-old 400, altered body 400";
});
await step("[simulated] a real-money notice sent to the test address is applied to nothing", async () => {
  const body = evt("payment_intent.succeeded", { id: "pi_live_fixture" }, true); const r = await post(T, body, sign(body, testSecret));
  if (r.status !== 200 || !r.text.includes("not a test event")) throw new Error(`${r.status} ${r.text}`); return r.text;
});
await step("[simulated] a notice from the earlier test account is acknowledged and applied to nothing", async () => {
  const body = evt("checkout.session.completed", { id: "cs_test_earlier", payment_status: "paid" }); const r = await post(`${M}?env=sandbox`, body, sign(body, managedSandbox));
  if (r.status !== 200 || !r.text.includes("earlier test account")) throw new Error(`${r.status} ${r.text}`); return r.text;
});
await step("[simulated] a genuinely signed real-money notice is refused outside the published site", async () => {
  const body = evt("payment_intent.succeeded", { id: "pi_live_fixture" }, true); const r = await post(`${M}?env=live`, body, sign(body, managedLive));
  if (r.status !== 400) throw new Error(`${r.status} ${r.text}`); return `400 ${r.text}`;
});
await step("[simulated] the old real-money address refuses in this environment", async () => {
  const body = evt("payment_intent.succeeded", { id: "pi_live_fixture" }, true); const r = await post("/api/public/stripe/webhook", body, sign(body, process.env["STRIPE_WEBHOOK_SECRET"] ?? ""));
  if (r.status !== 400) throw new Error(`${r.status} ${r.text}`); return `400 ${r.text}`;
});

const counts = { pass: results.filter((r) => r.status === "PASS").length, fail: results.filter((r) => r.status === "FAIL").length, blocked: results.filter((r) => r.status === "BLOCKED").length };
writeFileSync(new URL("./last-run.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), account: PLATFORM_ACCOUNT_ID, mode: "test", environment: "draft (isolated backend)", counts, results }, null, 1));
console.log(JSON.stringify(counts));
void Stripe;
