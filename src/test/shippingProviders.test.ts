// EasyPost primary, Shippo backup (Owner decision Dec 19 2026): provider order, failover without a second label,
// envelope eligibility, mail scans that never count as delivery, signed notices, and ledger lines.
import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { envelopeShortfall, usableByMode, TRADE_SHIPMENT_KIND, DEFAULT_PROVIDER_SETTINGS, LETTER_SCAN_IS_DELIVERY_PROOF, easyPostCarrierName, easyPostPackageStep, easyPostServiceName, failoverAllowed, letterDecision, normalizeProviderSettings, parseEasyPostRate, requireEasyPostRate, providerOfTransaction, providerPlan, purchaseOutcome, type EnvelopeFacts } from "@/lib/shippingProviders";
import { releaseConfirmedTrackedRefund, releaseConfirmedEnvelopeRefund } from "@/lib/postageRefundCompletion.server";
import { easyPostKey, refundStatus, shipmentCostCents, verifyEasyPostWebhook } from "@/lib/easypost.server";

type Row = Record<string, any>;
const state = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, rpc: [] as { name: string; args: any }[], rpcError: null as any, missing: new Set<string>() }));
function fakeDb() {
  const get = (r: Row, col: string) => { const m = /^(\w+)->>(\w+)$/.exec(col); return m ? r[m[1]!]?.[m[2]!] : r[col]; };
  const from = (table: string): any => {
    const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null; let limit = Infinity; let desc: string | null = null;
    const rows = () => { let out = (state.tables[table] ??= []).filter((r) => tests.every((t) => t(r))); if (desc) out = [...out].sort((a, b) => String(b[desc!]).localeCompare(String(a[desc!]))); return out.slice(0, limit); };
    const run = () => {
      if (state.missing.has(table)) return { data: null, error: { code: "PGRST205" }, count: null };
      const hit = rows();
      if (patch) for (const r of hit) Object.assign(r, patch);
      return { data: hit, error: null, count: hit.length };
    };
    const api: any = {
      select: () => api, order: (c: string, o?: { ascending?: boolean }) => { if (o?.ascending === false) desc = c; return api; }, limit: (n: number) => { limit = n; return api; },
      eq: (c: string, v: any) => { tests.push((r) => get(r, c) === v); return api; }, in: (c: string, v: any[]) => { tests.push((r) => v.includes(get(r, c))); return api; },
      is: (c: string, v: any) => { tests.push((r) => (get(r, c) ?? null) === v); return api; }, gt: (c: string, v: any) => { tests.push((r) => String(get(r, c)) > String(v)); return api; }, gte: () => api, lt: () => api, not: () => api,
      update: (p: Row) => { patch = p; return api; },
      insert: async (input: Row | Row[]) => {
        if (state.missing.has(table)) return { error: { code: "PGRST205" } };
        const t = (state.tables[table] ??= []);
        for (const row of Array.isArray(input) ? input : [input]) {
          if (table === "shipping_ledger" && t.some((l) => l.order_id === row["order_id"] && l.kind === row["kind"] && l.reference === row["reference"])) return { error: { code: "23505" } };
          // The alerts table refuses any severity outside these three, exactly as the database does.
          if (table === "financial_integrity_alerts" && !["info", "warning", "critical"].includes(row["severity"])) return { error: { code: "23514", message: "severity check" } };
          // A table that refuses a repeated key answers with the database's duplicate code.
          try { t.push({ created_at: new Date(Date.now() + t.length).toISOString(), ...row }); } catch { return { error: { code: "23505" } }; }
        }
        return { error: null };
      },
      neq: (c: string, v: any) => { tests.push((r) => get(r, c) !== v); return api; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; }, single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return api;
  };
  return { from, rpc: async (name: string, args: any) => { state.rpc.push({ name, args }); return { error: state.rpcError }; } };
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeDb() }));
// These notices arrive at the published site, the only address allowed to use the real postage key.
vi.mock("@/lib/paymentClients.server", async (original) => ({ ...(await original<typeof import("@/lib/paymentClients.server")>()), onLiveSite: () => true }));

const SELLER = "11111111-1111-4111-8111-111111111111", ORDER = "22222222-2222-4222-8222-222222222222";
const letter: EnvelopeFacts = { weightOz: 1, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid: false, valueCents: 500, onlyRawCards: true, domestic: true };
const on = { easypost: true, shippo: true };

describe("seller label retrieval after verification", () => {
  beforeEach(() => { state.tables = {}; state.missing.clear(); });
  it("refuses both the byte-source and legacy reprint path before any provider request", async () => {
    const s = await import("@/lib/shippingProviders.server");
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    try {
      for (const proof of [{ dropoff_scanned_at: "2026-12-26" }, { envelope_mailed_at: "2026-12-26" }, { status: "delivered" }, { first_scan_at: "2026-12-26" }]) {
        state.tables.orders = [{ id: ORDER, seller_id: SELLER, payment_status: "paid", label_url: "https://easypost.com/label", ...proof }];
        expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
        expect(await s.reprintEnvelopePostage(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, error: expect.stringContaining("authorized label reprint") });
      }
      expect(fetcher).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("allows an unverified seller's own original label but not another account's", async () => {
    const s = await import("@/lib/shippingProviders.server");
    state.tables.orders = [{ id: ORDER, seller_id: SELLER, payment_status: "paid", shipment_verified_at: "2026-12-26", label_url: "https://easypost.com/label" }];
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: true, url: "https://easypost.com/label" });
    expect(await s.sellerLabelSource(fakeDb(), "other", ORDER)).toMatchObject({ ok: false, missing: true });
  });
  it("opens a locked label only under an unused, unexpired staff authorization, from the server-only kept file", async () => {
    const s = await import("@/lib/shippingProviders.server");
    const soon = new Date(Date.now() + 20 * 60_000).toISOString(), past = new Date(Date.now() - 60_000).toISOString();
    // After the lock the order itself carries no file address.
    state.tables.orders = [{ id: ORDER, seller_id: SELLER, payment_status: "paid", status: "pending", dropoff_scanned_at: "2026-12-26", label_url: null }];
    state.tables.order_label_files = [{ order_id: ORDER, label_url: "https://easypost.com/kept" }];
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
    state.tables.order_label_reprints = [{ id: "r-expired", order_id: ORDER, used_at: null, expires_at: past, authorized_at: past }, { id: "r-used", order_id: ORDER, used_at: past, expires_at: soon, authorized_at: past }];
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
    state.tables.order_label_reprints.push({ id: "r-open", order_id: ORDER, used_at: null, expires_at: soon, authorized_at: soon });
    expect(await s.sellerLabelSource(fakeDb(), "other", ORDER)).toMatchObject({ ok: false, missing: true });
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toEqual({ ok: true, url: "https://easypost.com/kept", orderNumber: null, reprintId: "r-open" });
    await s.closeLabelReprint(fakeDb(), "r-open");
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
  });
  it("never opens a closed order's label, even with an authorization, and treats a missing authorization table as none", async () => {
    const s = await import("@/lib/shippingProviders.server");
    const soon = new Date(Date.now() + 20 * 60_000).toISOString();
    state.tables.order_label_reprints = [{ id: "r-open", order_id: ORDER, used_at: null, expires_at: soon, authorized_at: soon }];
    for (const closed of [{ status: "cancelled", payment_status: "paid" }, { status: "refunded", payment_status: "refunded" }]) {
      state.tables.orders = [{ id: ORDER, seller_id: SELLER, label_url: "https://easypost.com/label", ...closed }];
      expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
    }
    state.tables.orders = [{ id: ORDER, seller_id: SELLER, payment_status: "paid", status: "shipped", label_url: null }];
    state.missing.add("order_label_reprints");
    expect(await s.sellerLabelSource(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: false, forbidden: true });
  });
});

describe("which provider is asked", () => {
  it("issues every label through EasyPost only, with no backup provider (Owner rule, Dec 25 2026)", () => {
    expect(providerPlan("package", on, on)).toEqual(["easypost"]);
    expect(providerPlan("letter", on, on)).toEqual(["easypost"]);
    expect(providerPlan("package", { easypost: false, shippo: true }, on)).toEqual([]);
    expect(providerPlan("package", on, { easypost: false, shippo: true })).toEqual([]);
    expect(providerPlan("letter", { easypost: false, shippo: true }, on)).toEqual([]);
  });
  it("lets the seller try EasyPost again after it refused, instead of switching provider", () => {
    expect(providerPlan("package", on, on, ["easypost"])).toEqual(["easypost"]);
    expect(providerPlan("letter", on, on, ["easypost"])).toEqual(["easypost"]);
  });
  it("keeps EasyPost only until switches are stored, and ignores unknown rows", () => {
    expect(normalizeProviderSettings(null)).toEqual(DEFAULT_PROVIDER_SETTINGS);
    expect(normalizeProviderSettings([{ provider: "shippo", enabled: false }, { provider: "stamps", enabled: false }, { provider: "easypost", enabled: "no" }])).toEqual({ easypost: true, shippo: false });
  });
  it("reads the provider from a rate and from a stored label", () => {
    expect(parseEasyPostRate("ep:shp_abc123:rate_def456")).toEqual({ shipmentId: "shp_abc123", rateId: "rate_def456" });
    expect(parseEasyPostRate("b1c2d3e4f5a6")).toBeNull();
    expect(parseEasyPostRate("ep:shp_abc:rate_x/../y")).toBeNull();
    expect(providerOfTransaction("shp_0a1b2c")).toBe("easypost");
    expect(providerOfTransaction("915d94940ea54c3a80cbfa328722f5a1")).toBe("shippo");
    expect(providerOfTransaction(null)).toBeNull();
  });
});

describe("failover never buys a second label", () => {
  it("allows the backup only after a clear refusal", () => {
    expect(failoverAllowed(purchaseOutcome({ httpStatus: 422, hasPostage: false }))).toBe(true);
    for (const httpStatus of [null, 500, 502, 503, 408, 409, 429]) expect(failoverAllowed(purchaseOutcome({ httpStatus, hasPostage: false }))).toBe(false);
  });
  it("treats postage found on read-back as bought, whatever the first answer was", () => {
    expect(purchaseOutcome({ httpStatus: null, hasPostage: true })).toBe("bought");
    expect(purchaseOutcome({ httpStatus: 422, hasPostage: true })).toBe("bought");
  });
});

describe("envelope letter postage", () => {
  it("takes cards in top loaders as an ordinary letter when the finished envelope bends and is within limits", () => {
    expect(letterDecision(letter)).toEqual({ eligible: true, nonmachinable: false, problem: null });
    expect(letterDecision({ ...letter, weightOz: 3.5, thicknessIn: 0.25 })).toMatchObject({ eligible: true, nonmachinable: false });
  });
  it("adds the non-machinable surcharge only when required: a stiff envelope or an unusual shape", () => {
    expect(letterDecision({ ...letter, rigid: true })).toMatchObject({ eligible: true, nonmachinable: true });
    expect(letterDecision({ ...letter, lengthIn: 5, heightIn: 5 })).toMatchObject({ eligible: true, nonmachinable: true });
    expect(letterDecision({ ...letter, lengthIn: 11, heightIn: 3.6 })).toMatchObject({ eligible: true, nonmachinable: true });
  });
  it("refuses anything that is not a letter, with nothing chosen in its place", () => {
    for (const bad of [{ weightOz: 3.6 }, { thicknessIn: 0.26 }, { lengthIn: 12 }, { heightIn: 6.2, lengthIn: 7 }, { lengthIn: 4.9, heightIn: 3.5 }, { valueCents: 2000 }, { onlyRawCards: false }, { domestic: false }, { weightOz: 0 }, { thicknessIn: Number.NaN }]) {
      const d = letterDecision({ ...letter, ...bad });
      expect(d.eligible, JSON.stringify(bad)).toBe(false);
      expect(d.problem).toBeTruthy();
    }
  });
  it("measures the envelope whichever way round the seller typed it", () => expect(letterDecision({ ...letter, lengthIn: 3.6, heightIn: 6.5 })).toMatchObject({ eligible: true, nonmachinable: false }));
});

describe("tracking", () => {
  it("maps EasyPost package statuses to order steps", () => {
    expect(easyPostPackageStep("pre_transit", false)).toBe("label_created");
    expect(easyPostPackageStep("in_transit", false)).toBe("shipped");
    expect(easyPostPackageStep("out_for_delivery", true)).toBe("in_transit");
    expect(easyPostPackageStep("delivered", true)).toBe("delivered");
    expect(easyPostPackageStep("return_to_sender", true)).toBe("returned");
    expect(easyPostPackageStep("failure", true)).toBe("delivery_failed");
    expect(easyPostPackageStep("unknown", true)).toBeNull();
  });
  it("never treats a letter scan as delivery proof", () => expect(LETTER_SCAN_IS_DELIVERY_PROOF).toBe(false));
  it("names carriers and services the way buyer-paid services are stored", () => {
    expect([easyPostCarrierName("USPS"), easyPostServiceName("USPS", "Priority")]).toEqual(["USPS", "Priority Mail"]);
    expect(easyPostServiceName("USPS", "GroundAdvantage")).toBe("Ground Advantage");
    expect([easyPostCarrierName("FedExDefault"), easyPostServiceName("FedExDefault", "FEDEX_GROUND")]).toEqual(["FedEx", "Ground"]);
  });
});

describe("EasyPost connection rules", () => {
  const test = { EASYPOST_TEST_API_KEY: "EZTKfixture", SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co" };
  it("uses only the test key until the Owner releases real postage", () => {
    expect(easyPostKey(test)?.mode).toBe("test");
    expect(easyPostKey({ ...test, EASYPOST_API_KEY: "EZAKfixture" })?.mode).toBe("test");
    expect(easyPostKey({ ...test, EASYPOST_API_KEY: "EZAKfixture", EASYPOST_LIVE_RELEASED: "true" })?.mode).toBe("production");
    expect(easyPostKey({ ...test, EASYPOST_API_KEY: "EZAKfixture", EASYPOST_LIVE_RELEASED: "yes" })?.mode).toBe("test");
  });
  it("never uses the real key outside the app's own backend", () => expect(easyPostKey({ EASYPOST_TEST_API_KEY: "EZTKfixture", EASYPOST_API_KEY: "EZAKfixture", EASYPOST_LIVE_RELEASED: "true", SUPABASE_URL: "http://127.0.0.1:54321" })?.mode).toBe("test"));
  it("has no key when none is stored or the key is of the wrong kind", () => { expect(easyPostKey({})).toBeNull(); expect(easyPostKey({ EASYPOST_TEST_API_KEY: "EZAKwrong" })).toBeNull(); });
  it("accepts only EasyPost's own signature and fails closed", () => {
    const raw = JSON.stringify({ description: "tracker.updated" }), secret = "fixture-secret";
    const sig = `hmac-sha256-hex=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    expect(verifyEasyPostWebhook(raw, sig, secret)).toBe(true);
    expect(verifyEasyPostWebhook(raw + " ", sig, secret)).toBe(false);
    expect(verifyEasyPostWebhook(raw, sig, "other")).toBe(false);
    expect(verifyEasyPostWebhook(raw, null, secret)).toBe(false);
    expect(verifyEasyPostWebhook(raw, sig, undefined)).toBe(false);
  });
  it("counts postage, insurance and label fees as the cost, and reports a refund as done only when refunded", () => {
    expect(shipmentCostCents({ id: "shp_1", mode: "test", fees: [{ type: "LabelFee", amount: "0.00000" }, { type: "PostageFee", amount: "11.36000" }, { type: "InsuranceFee", amount: "1.50000" }] })).toBe(1286);
    expect(shipmentCostCents({ id: "shp_1", mode: "test", selected_rate: { id: "rate_1", carrier: "USPS", service: "First", rate: "0.78" } })).toBe(78);
    expect([refundStatus("submitted"), refundStatus("refunded"), refundStatus("rejected"), refundStatus(null)]).toEqual(["QUEUED", "SUCCESS", "ERROR", "QUEUED"]);
  });
});

// ---- Server steps against a stand-in EasyPost ------------------------------------------------------------------
type Call = { method: string; path: string; body: any };
const calls: Call[] = [];
let answer: (c: Call) => { status: number; body: any } | "timeout";
const shipment = (over: Row = {}) => ({ id: "shp_test1", mode: "test", reference: `order:${ORDER}`, from_address: { zip: "10118", country: "US" }, to_address: { zip: "94043", country: "US" }, rates: [{ id: "rate_ga", carrier: "USPS", service: "GroundAdvantage", rate: "7.05", delivery_days: 5 }, { id: "rate_pm", carrier: "USPS", service: "Priority", rate: "14.33", delivery_days: 2 }], ...over });
const boughtShipment = (over: Row = {}) => shipment({ postage_label: { label_url: "https://easypost.test/label.pdf" }, tracking_code: "9400100000000000000000", tracker: { public_url: "https://track.test/x" }, fees: [{ type: "PostageFee", amount: "7.05000" }], ...over });
const order = (over: Row = {}) => ({ id: ORDER, seller_id: SELLER, title: "Charizard", category: "pokemon", amount: 5.8, shipping_amount: 0.8, payment_status: "paid", status: "paid", is_giveaway: false, paid_at: "2026-12-19T12:00:00Z", delivery_choice: null, tracking_number: null, label_transaction_id: null, envelope_mailed_at: null, label_purchase_started_at: null, shipping_status: "pending_shipment", ship_name: "Buyer", ship_address: "1600 Amphitheatre Pkwy", ship_city: "Mountain View", ship_state: "CA", ship_zip: "94043", ship_country: "US", ...over });
const envelope = { orderId: ORDER, weightOz: 1, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid: false };

describe("EasyPost purchases", () => {
  beforeEach(() => {
    calls.length = 0; state.tables = { orders: [order()], profiles: [{ id: SELLER, full_name: "Seller", address_line1: "350 5th Ave", address_city: "New York", address_state: "NY", address_zip: "10118", address_country: "US", phone: "2125550100" }], user_roles: [{ user_id: SELLER, role: "owner" }] };
    state.rpc = []; state.rpcError = null; state.missing = new Set(["shipping_provider_settings"]);
    process.env["EASYPOST_TEST_API_KEY"] = "EZTKfixture"; delete process.env["EASYPOST_API_KEY"]; process.env["SHIPPO_API_KEY"] = "shippo_test_fixture";
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const c = { method: init?.method ?? "GET", path: String(url).replace("https://api.easypost.com/v2", ""), body: init?.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      const a = answer(c);
      if (a === "timeout") throw new Error("timeout");
      return new Response(JSON.stringify(a.body), { status: a.status });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env["EASYPOST_TEST_API_KEY"]; delete process.env["SHIPPO_API_KEY"]; });
  const server = () => import("@/lib/shippingProviders.server");
  const ep = { shipmentId: "shp_test1", rateId: "rate_ga" };
  const quoted = { provider: "USPS", servicelevel: { name: "Ground Advantage" } };

  it("keeps a pending refund's label accessible and its purchase lock closed", async () => {
    state.tables["orders"]![0].label_purchase_started_at = "2026-12-25T23:52:50Z";
    state.tables["shipment_events"] = [{ order_id: ORDER, source: "easypost_envelope_postage", created_at: "2026-12-25", raw: { shipment_id: "shp_test1" } }];
    answer = (c) => ({ status: 200, body: shipment({ refund_status: "submitted", postage_label: { label_url: "https://easypost.test/label.pdf" } }) });
    const s = await server();
    expect(await s.refundEnvelopePostage(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: true, status: "QUEUED" });
    expect(state.tables["orders"]![0].label_purchase_started_at).toBe("2026-12-25T23:52:50Z");
    expect(await s.reprintEnvelopePostage(fakeDb(), SELLER, ORDER)).toMatchObject({ ok: true, labelUrl: "https://easypost.test/label.pdf" });
    expect(await s.envelopePostagePrinted(fakeDb(), SELLER, [ORDER])).toContain(ORDER);
  });
  it("refuses old or invented provider rates before a new purchase", () => {
    expect(() => requireEasyPostRate("old-shippo-rate")).toThrow("EasyPost");
    expect(() => requireEasyPostRate("ep:shp_x:rate_x/../y")).toThrow("EasyPost");
    expect(requireEasyPostRate("ep:shp_x:rate_y")).toEqual({ shipmentId: "shp_x", rateId: "rate_y" });
  });
  it.each(["rejected", "not_applicable"])("retains refused envelope postage and records %s", async (refusal) => {
    state.tables["orders"]![0].label_purchase_started_at = "2026-12-25T23:52:50Z";
    state.tables["shipment_events"] = [{ order_id: ORDER, source: "easypost_envelope_postage", created_at: "2026-12-25", raw: { shipment_id: "shp_test1", orders: [ORDER] } }];
    answer = () => ({ status: 200, body: shipment({ refund_status: refusal }) });
    const result = await (await server()).refundEnvelopePostage(fakeDb(), SELLER, ORDER);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(refusal) });
    expect(state.tables["orders"]![0].label_purchase_started_at).toBe("2026-12-25T23:52:50Z");
    expect(state.tables["shipment_events"]!.find(e => e.source === "easypost_envelope_refund_failed")?.raw.reason_code).toBe(refusal);
    expect(state.tables["shipment_events"]!.some(e => e.source === "easypost_envelope_refund")).toBe(false);
    expect(calls.every(c => c.path.endsWith("/refund"))).toBe(true);
  });
  it("reports a missing refund answer without claiming refusal or buying replacement postage", async () => {
    answer = () => "timeout";
    expect(await (await server()).refundEasyPost("shp_test1")).toMatchObject({ status: "ERROR", reasonCode: "no_answer", reason: expect.stringContaining("not confirmed") });
    expect(calls).toHaveLength(1);
  });
  it("counts a purchase whose answer never arrived as bought when the shipment is read back with postage", async () => {
    answer = (c) => (c.method === "POST" ? "timeout" : { status: 200, body: boughtShipment() });
    const tx = await (await server()).purchaseEasyPost(fakeDb(), ORDER, ep, 0, quoted);
    expect(tx).toMatchObject({ status: "SUCCESS", object_id: "shp_test1", tracking_number: "9400100000000000000000", rate: { amount: "7.05" } });
    expect(calls.filter((c) => c.path.endsWith("/buy"))).toHaveLength(1);
  });
  it("keeps the order locked when neither the purchase nor the read-back answered", async () => {
    answer = () => "timeout";
    expect(await (await server()).purchaseEasyPost(fakeDb(), ORDER, ep, 0, quoted)).toBeNull();
    expect(state.tables["shipment_events"] ?? []).toHaveLength(0);
    expect(state.tables["financial_integrity_alerts"]?.[0]).toMatchObject({ kind: "shipping_provider_outcome_unknown", order_id: ORDER });
  });
  it("keeps the order locked after a server error with no postage visible", async () => {
    answer = (c) => (c.method === "POST" ? { status: 503, body: {} } : { status: 200, body: shipment() });
    expect(await (await server()).purchaseEasyPost(fakeDb(), ORDER, ep, 0, quoted)).toBeNull();
  });
  it("records a clear refusal with no price in the history, and the seller may try EasyPost again", async () => {
    answer = (c) => (c.method === "POST" ? { status: 422, body: { error: { message: "Unable to buy" } } } : { status: 200, body: shipment() });
    const tx = await (await server()).purchaseEasyPost(fakeDb(), ORDER, ep, 0, quoted);
    expect(tx?.status).toBe("ERROR");
    const ev = state.tables["shipment_events"]?.[0];
    expect(ev).toMatchObject({ order_id: ORDER, source: "easypost_label_declined", raw: { provider: "easypost", shipment_id: "shp_test1" } });
    // The time of the record is left out: a clock reading such as 17.053 is not a price.
    expect(JSON.stringify({ ...ev, created_at: undefined })).not.toMatch(/7\.05|amount|cost/);
    // The refused shipment is read back without postage, so the backup may now serve this order.
    expect(await (await server()).orderLabelPlan(fakeDb(), ORDER)).toEqual(["easypost"]);
  });
  it("refuses the backup while a refused shipment turns out to hold postage", async () => {
    state.tables["shipment_events"] = [{ order_id: ORDER, source: "easypost_label_declined", raw: { shipment_id: "shp_test1" }, created_at: new Date().toISOString() }];
    answer = () => ({ status: 200, body: boughtShipment() });
    await expect((await server()).orderLabelPlan(fakeDb(), ORDER)).rejects.toThrow(/may already exist/);
    expect(state.tables["financial_integrity_alerts"]?.[0]).toMatchObject({ kind: "shipping_provider_failover_blocked" });
  });
  it("refuses the backup while a refused shipment cannot be checked", async () => {
    state.tables["shipment_events"] = [{ order_id: ORDER, source: "easypost_label_declined", raw: { shipment_id: "shp_test1" }, created_at: new Date().toISOString() }];
    answer = () => "timeout";
    await expect((await server()).orderLabelPlan(fakeDb(), ORDER)).rejects.toThrow(/could not be checked/);
  });
  it("stops when the Owner's switches cannot be read, instead of guessing", async () => {
    state.missing = new Set();
    const db = fakeDb(); const from = db.from;
    db.from = (t: string) => (t === "shipping_provider_settings" ? { select: async () => ({ data: null, error: { code: "42501" } }) } : from(t));
    await expect((await server()).orderLabelPlan(db, ORDER)).rejects.toThrow(/could not be read/);
  });
  it("binds a rate to its own order and allows only the cheapest label", async () => {
    answer = () => ({ status: 200, body: shipment() });
    const s = await server(), seller = { address_zip: "10118", address_country: "US" };
    expect((await s.bindEasyPostRate(fakeDb(), order(), seller, ep)).quotedRate).toMatchObject({ provider: "USPS", amount: "7.05", servicelevel: { name: "Ground Advantage" } });
    await expect(s.bindEasyPostRate(fakeDb(), order(), seller, { shipmentId: "shp_test1", rateId: "rate_pm" })).rejects.toThrow(/isn't available/);
    await expect(s.bindEasyPostRate(fakeDb(), order({ id: "33333333-3333-4333-8333-333333333333" }), seller, ep)).rejects.toThrow(/doesn't match/);
    await expect(s.bindEasyPostRate(fakeDb(), order({ ship_zip: "10001" }), seller, ep)).rejects.toThrow(/doesn't match/);
    answer = () => ({ status: 200, body: boughtShipment() });
    await expect(s.bindEasyPostRate(fakeDb(), order(), seller, ep)).rejects.toThrow(/already exists/);
  });
  it("reports the address counter a quote was priced for, and refuses a counter-carrying quote made for another order", async () => {
    const s = await server(), seller = { address_zip: "10118", address_country: "US" };
    answer = () => ({ status: 200, body: shipment() });
    expect((await s.bindEasyPostRate(fakeDb(), order(), seller, ep)).quotedRevision).toBeNull();
    answer = () => ({ status: 200, body: shipment({ reference: `order:${ORDER}:r2` }) });
    expect((await s.bindEasyPostRate(fakeDb(), order(), seller, ep)).quotedRevision).toBe(2);
    answer = () => ({ status: 200, body: shipment({ reference: "order:33333333-3333-4333-8333-333333333333:r2" }) });
    await expect(s.bindEasyPostRate(fakeDb(), order(), seller, ep)).rejects.toThrow(/doesn't match/);
  });
  it("names the order and the address counter on a new quote, and only the order while the database has no counter", async () => {
    const s = await server(), addr = { name: "n", street1: "1 A St", city: "c", state: "NY", zip: "10118", country: "US" }, parcel = { weightOz: 4, lengthIn: 6, widthIn: 4, heightIn: 1 };
    answer = () => ({ status: 200, body: shipment() });
    calls.length = 0;
    await s.quoteEasyPostOrder({ orderId: ORDER, addressRevision: 3, from: addr as never, to: addr as never, parcel, signature: false });
    await s.quoteEasyPostOrder({ orderId: ORDER, addressRevision: null, from: addr as never, to: addr as never, parcel, signature: false });
    expect(calls.filter((c) => c.method === "POST" && c.path.endsWith("/shipments")).map((c) => c.body.shipment.reference)).toEqual([`order:${ORDER}:r3`, `order:${ORDER}`]);
  });
  it("gives a buyer who paid for a faster service that service only", async () => {
    answer = () => ({ status: 200, body: shipment() });
    const s = await server(), seller = { address_zip: "10118", address_country: "US" }, paid = order({ delivery_choice: { environment: "live", carrier: "USPS", service: "Priority Mail", days: 2 } });
    expect((await s.bindEasyPostRate(fakeDb(), paid, seller, { shipmentId: "shp_test1", rateId: "rate_pm" })).quotedRate.amount).toBe("14.33");
    await expect(s.bindEasyPostRate(fakeDb(), paid, seller, ep)).rejects.toThrow(/buyer paid for/);
  });

  describe("prepaid envelope postage", () => {
    const letterShipment = (over: Row = {}) => shipment({ id: "shp_env1", reference: `envelope:${ORDER}`, rates: [{ id: "rate_first", carrier: "USPS", service: "First", rate: "0.78" }, { id: "rate_pm", carrier: "USPS", service: "Priority", rate: "14.33" }], ...over });
    it("buys letter postage once, leaves the order untracked and unshipped, and writes the ledger line", async () => {
      answer = (c) => c.path === "/shipments" ? { status: 201, body: letterShipment() } : c.path.endsWith("/buy") ? { status: 200, body: letterShipment({ postage_label: { label_url: "https://easypost.test/letter.pdf" }, tracking_code: "0004020819210163340494043135100", fees: [{ type: "PostageFee", amount: "0.78000" }] }) } : { status: 200, body: letterShipment() };
      const r = await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope);
      expect(r).toMatchObject({ ok: true, labelUrl: "https://easypost.test/letter.pdf", test: true, nonmachinable: false });
      expect(calls.find((c) => c.path === "/shipments")?.body.shipment).toMatchObject({ parcel: { predefined_package: "Letter", weight: 1 }, reference: `envelope:${ORDER}` });
      expect(calls.find((c) => c.path === "/shipments")?.body.shipment.options.machinable).toBeUndefined();
      expect(calls.find((c) => c.path.endsWith("/buy"))?.body).toEqual({ rate: { id: "rate_first" } });
      const o = state.tables["orders"]![0];
      expect(o).toMatchObject({ tracking_number: null, label_transaction_id: null, shipping_status: "pending_shipment", status: "paid", envelope_mailed_at: null });
      expect(o.label_purchase_started_at).toBeTruthy();
      expect(state.tables["shipping_ledger"]).toEqual([expect.objectContaining({ order_id: ORDER, kind: "postage_purchased", amount_cents: 78, environment: "test", reference: "label:shp_env1" })]);
      expect(state.rpc).toHaveLength(0);
      // A second request buys nothing.
      const again = await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope);
      expect(again).toMatchObject({ ok: false });
      expect(calls.filter((c) => c.path.endsWith("/buy"))).toHaveLength(1);
    });
    it("asks for the non-machinable rate only for a stiff envelope", async () => {
      answer = (c) => c.path === "/shipments" ? { status: 201, body: letterShipment() } : { status: 200, body: letterShipment({ postage_label: { label_url: "https://easypost.test/l.pdf" }, fees: [{ type: "PostageFee", amount: "1.27000" }] }) };
      const r = await (await server()).buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, rigid: true });
      expect(r).toMatchObject({ ok: true, nonmachinable: true });
      expect(calls.find((c) => c.path === "/shipments")?.body.shipment.options.machinable).toBe(false);
      expect(state.tables["shipping_ledger"]?.[0]).toMatchObject({ amount_cents: 127 });
    });
    it("never contacts the carrier for an envelope that is not a letter", async () => {
      answer = () => ({ status: 500, body: {} });
      for (const bad of [{ weightOz: 3.6 }, { thicknessIn: 0.3 }]) expect(await (await server()).buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, ...bad })).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ amount: 25.8 })];
      expect(await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ category: "sneakers", title: "Air Max" })];
      expect(await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ listing_id: "l1" })]; state.tables["listings"] = [{ id: "l1", category: "pokemon", department: null, title: "Charizard", product_details: { grading_company: "PSA" } }];
      expect(await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      expect(calls).toHaveLength(0);
    });
    it("never upgrades to a package service when USPS offers no letter rate", async () => {
      answer = () => ({ status: 201, body: letterShipment({ rates: [{ id: "rate_pm", carrier: "USPS", service: "Priority", rate: "14.33" }] }) });
      const r = await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope);
      expect(r).toMatchObject({ ok: false });
      expect(calls.some((c) => c.path.endsWith("/buy"))).toBe(false);
      expect(state.tables["orders"]![0].label_purchase_started_at).toBeNull();
      expect(state.tables["shipping_ledger"] ?? []).toHaveLength(0);
    });
    it("refuses an unpaid order, another seller's order and an order that already has a label", async () => {
      answer = () => ({ status: 500, body: {} });
      const s = await server();
      state.tables["orders"] = [order({ payment_status: "pending" })]; expect(await s.buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ seller_id: "99999999-9999-4999-8999-999999999999" })]; expect(await s.buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ tracking_number: "9400", label_transaction_id: "abc" })]; expect(await s.buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      state.tables["orders"] = [order({ label_purchase_started_at: "2026-12-19T12:00:00Z" })]; expect(await s.buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      expect(calls).toHaveLength(0);
    });
    it("keeps test postage away from ordinary sellers", async () => {
      state.tables["user_roles"] = [];
      expect(await (await server()).envelopePostageAccess(fakeDb(), SELLER)).toEqual({ available: false, test: true, reason: "test_mode" });
      expect(await (await server()).buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ ok: false });
      expect(calls).toHaveLength(0);
    });
    it("returns refunded postage to the ledger once, however often the confirmation arrives", async () => {
      state.tables["shipping_ledger"] = [{ order_id: ORDER, seller_id: SELLER, environment: "test", kind: "postage_purchased", amount_cents: 78, funder: "platform", reference: "label:shp_env1" }];
      const s = await server();
      expect(await s.recordEasyPostRefundConfirmed(fakeDb(), "shp_env1")).toBe("recorded");
      expect(await s.recordEasyPostRefundConfirmed(fakeDb(), "shp_env1")).toBe("already");
      expect(state.tables["shipping_ledger"]!.filter((l) => l.kind === "postage_refunded")).toEqual([expect.objectContaining({ amount_cents: 78, reference: "label-refund:shp_env1" })]);
      expect(await s.recordEasyPostRefundConfirmed(fakeDb(), "shp_unknown")).toBe("skipped");
    });
  });
});

describe("test keys, bundles, trades and estimates", () => {
  const BUYER = "33333333-3333-4333-8333-333333333333", ORDER2 = "44444444-4444-4444-8444-444444444444", TRADE = "55555555-5555-4555-8555-555555555555";
  beforeEach(() => {
    calls.length = 0; state.rpc = []; state.rpcError = null; state.missing = new Set(["shipping_provider_settings"]);
    state.tables = { orders: [order({ buyer_id: BUYER }), order({ id: ORDER2, buyer_id: BUYER, title: "Pikachu", amount: 4, shipping_amount: 0 })], profiles: [{ id: SELLER, full_name: "Seller", address_line1: "350 5th Ave", address_city: "New York", address_state: "NY", address_zip: "10118", address_country: "US", phone: "2125550100" }], user_roles: [{ user_id: SELLER, role: "owner" }] };
    process.env["EASYPOST_TEST_API_KEY"] = "EZTKfixture"; delete process.env["EASYPOST_API_KEY"]; process.env["SHIPPO_API_KEY"] = "shippo_test_fixture";
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const c = { method: init?.method ?? "GET", path: String(url).replace("https://api.easypost.com/v2", ""), body: init?.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      const a = answer(c);
      if (a === "timeout") throw new Error("timeout");
      return new Response(JSON.stringify(a.body), { status: a.status });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env["EASYPOST_TEST_API_KEY"]; delete process.env["SHIPPO_API_KEY"]; });
  const server = () => import("@/lib/shippingProviders.server");
  const letterShipment = (over: Row = {}) => shipment({ id: "shp_env2", reference: `envelope:${ORDER}`, rates: [{ id: "rate_first", carrier: "USPS", service: "First", rate: "1.07" }], ...over });
  const sold = letterShipment({ postage_label: { label_url: "https://easypost.test/b.pdf" }, fees: [{ type: "PostageFee", amount: "1.07000" }] });

  it("does not let a retained Shippo key disable the exclusive EasyPost provider", () => {
    expect(usableByMode({ easypost: "test", shippo: "test" })).toEqual({ easypost: true, shippo: false });
    expect(usableByMode({ easypost: "test", shippo: "production" })).toEqual({ easypost: true, shippo: false });
    expect(usableByMode({ easypost: "production", shippo: "test" })).toEqual({ easypost: true, shippo: false });
    expect(usableByMode({ easypost: null, shippo: "test" })).toEqual({ easypost: false, shippo: false });
  });
  it("ignores a retained live Shippo key when selecting EasyPost", async () => {
    process.env["SHIPPO_API_KEY"] = "shippo_live_fixture";
    expect((await server()).usableProviders({ EASYPOST_TEST_API_KEY: "EZTKfixture", SHIPPO_API_KEY: "shippo_live_fixture", SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co" })).toEqual({ easypost: true, shippo: false });
  });
  it("names the seller for a stiff envelope the listing did not declare, and for free shipping; nothing when the buyer paid enough", () => {
    expect(envelopeShortfall({ postageCents: 127, buyerShippingCents: 80, nonmachinable: true, declaredStiff: false })).toMatchObject({ cents: 47, owedBy: "seller" });
    expect(envelopeShortfall({ postageCents: 127, buyerShippingCents: 129, nonmachinable: true, declaredStiff: true })).toBeNull();
    expect(envelopeShortfall({ postageCents: 78, buyerShippingCents: 0, nonmachinable: false, declaredStiff: false })).toMatchObject({ cents: 78, owedBy: "seller" });
    expect(envelopeShortfall({ postageCents: 136, buyerShippingCents: 109, nonmachinable: false, declaredStiff: false })).toMatchObject({ cents: 27, owedBy: "review" });
    expect(envelopeShortfall({ postageCents: 78, buyerShippingCents: 80, nonmachinable: false, declaredStiff: false })).toBeNull();
  });
  it("buys one postage for a buyer's two envelope orders: both locked, both recorded, one ledger line", async () => {
    answer = (c) => c.path === "/shipments" ? { status: 201, body: letterShipment() } : c.path.endsWith("/buy") ? { status: 200, body: sold } : { status: 200, body: letterShipment() };
    const s = await server();
    expect((await s.envelopeBundleMates(fakeDb(), SELLER, ORDER)).map((m) => m.id)).toEqual([ORDER2]);
    const r = await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, weightOz: 1.4, withOrderIds: [ORDER2] });
    expect(r).toMatchObject({ ok: true });
    expect(calls.filter((c) => c.path.endsWith("/buy"))).toHaveLength(1);
    expect(state.tables["orders"]!.every((o) => !!o.label_purchase_started_at && o.tracking_number === null && o.shipping_status === "pending_shipment" && o.envelope_mailed_at === null)).toBe(true);
    expect(state.tables["shipment_events"]!.filter((e) => e.source === "easypost_envelope_postage").map((e) => e.order_id).sort()).toEqual([ORDER, ORDER2].sort());
    expect(state.tables["shipping_ledger"]).toEqual([expect.objectContaining({ order_id: ORDER, kind: "postage_purchased", amount_cents: 107, reference: "label:shp_env2" })]);
    // Neither order can get a second postage, alone or together.
    expect(await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, orderId: ORDER2 })).toMatchObject({ ok: false });
    expect(calls.filter((c) => c.path.endsWith("/buy"))).toHaveLength(1);
    // A refund frees both orders, and is refused once either was mailed.
    answer = () => ({ status: 200, body: { ...sold, refund_status: "submitted" } });
    expect(await s.refundEnvelopePostage(fakeDb(), SELLER, ORDER2)).toMatchObject({ ok: true });
    expect(state.tables["orders"]!.every((o) => !!o.label_purchase_started_at)).toBe(true);
  });
  it("refuses a shared envelope across addresses, above $20 together, or once one order was mailed, without contacting the carrier", async () => {
    answer = () => ({ status: 500, body: {} });
    const s = await server();
    state.tables["orders"]![1].ship_zip = "10001";
    expect(await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, withOrderIds: [ORDER2] })).toMatchObject({ ok: false });
    expect(await s.envelopeBundleMates(fakeDb(), SELLER, ORDER)).toEqual([]);
    state.tables["orders"]![1].ship_zip = "94043"; state.tables["orders"]![1].amount = 16;
    expect(await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, withOrderIds: [ORDER2] })).toMatchObject({ ok: false });
    state.tables["orders"]![1].amount = 4; state.tables["orders"]![1].buyer_id = "66666666-6666-4666-8666-666666666666";
    expect(await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, withOrderIds: [ORDER2] })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    expect(state.tables["orders"]!.every((o) => o.label_purchase_started_at === null)).toBe(true);
  });
  it("gives every claim back when one order of a bundle cannot be locked", async () => {
    answer = () => ({ status: 500, body: {} });
    const s = await server();
    // The second order is taken by another purchase between the checks and the lock.
    const realFrom = fakeDb().from; let n = 0;
    const racing = { ...fakeDb(), from: (t: string) => { const api = realFrom(t); if (t === "orders") { const u = api.update; api.update = (p: Row) => { if (p["label_purchase_started_at"] && ++n === 2) state.tables["orders"]!.find((o) => o.id === [ORDER, ORDER2].sort()[1])!.label_purchase_started_at = "2026-12-19T12:00:00Z"; return u(p); }; } return api; } };
    const r = await s.buyEnvelopePostage(racing, SELLER, { ...envelope, withOrderIds: [ORDER2] });
    expect(r).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    expect(state.tables["orders"]!.find((o) => o.id === [ORDER, ORDER2].sort()[0])!.label_purchase_started_at).toBeNull();
  });
  it("a trade always ships as a tracked package, and an unconfirmed trade label is never treated as refused", async () => {
    expect(TRADE_SHIPMENT_KIND).toBe("package");
    const s = await server();
    const ep = { shipmentId: "shp_trade1", rateId: "rate_ga" };
    answer = () => "timeout";
    expect(await s.purchaseEasyPostTrade(fakeDb(), TRADE, "from", ep)).toEqual({ outcome: "unknown" });
    expect(state.tables["financial_integrity_alerts"]).toEqual([expect.objectContaining({ kind: "shipping_provider_outcome_unknown", severity: "critical" })]);
    expect(await s.tradeLabelPlan(fakeDb(), TRADE, "from")).toEqual(["easypost"]);
    // The same option pressed again finds the postage and finishes; a different option is refused.
    const bought = boughtShipment({ id: "shp_trade1", reference: `trade:${TRADE}:from`, selected_rate: { id: "rate_ga" } });
    answer = (c) => (c.method === "POST" ? { status: 422, body: { error: { message: "already purchased" } } } : { status: 200, body: bought });
    expect(await s.bindEasyPostTradeRate(TRADE, "from", ep)).toMatchObject({ costCents: 705, carrier: "USPS", alreadyBought: true });
    await expect(s.bindEasyPostTradeRate(TRADE, "from", { shipmentId: "shp_trade1", rateId: "rate_pm" })).rejects.toThrow(/already exists/);
    await expect(s.bindEasyPostTradeRate(TRADE, "to", ep)).rejects.toThrow(/doesn't match/);
    expect(await s.purchaseEasyPostTrade(fakeDb(), TRADE, "from", ep)).toMatchObject({ outcome: "bought", tracking: "9400100000000000000000", shipmentId: "shp_trade1" });
  });
  it("keeps a trade on EasyPost after a clear refusal of that side", async () => {
    const s = await server();
    answer = (c) => (c.method === "POST" ? { status: 422, body: { error: { message: "no" } } } : { status: 200, body: shipment({ id: "shp_trade2", reference: `trade:${TRADE}:to` }) });
    expect(await s.purchaseEasyPostTrade(fakeDb(), TRADE, "to", { shipmentId: "shp_trade2", rateId: "rate_ga" })).toEqual({ outcome: "declined" });
    expect(await s.tradeLabelPlan(fakeDb(), TRADE, "to")).toEqual(["easypost"]);
    expect(await s.tradeLabelPlan(fakeDb(), TRADE, "from")).toEqual(["easypost"]);
    // The refused option is still unbought, so the buy step must see the refusal in the plan and stop before charging.
    expect(await s.bindEasyPostTradeRate(TRADE, "to", { shipmentId: "shp_trade2", rateId: "rate_ga" })).toMatchObject({ alreadyBought: false });
  });
  it("reconciles a bundle as one postage, not one per order", async () => {
    answer = (c) => c.path === "/shipments" ? { status: 201, body: letterShipment() } : c.path.endsWith("/buy") ? { status: 200, body: sold } : { status: 200, body: letterShipment() };
    const s = await server();
    expect(await s.buyEnvelopePostage(fakeDb(), SELLER, { ...envelope, weightOz: 1.4, withOrderIds: [ORDER2] })).toMatchObject({ ok: true });
    const report = await s.readProvidersReport(fakeDb(), SELLER);
    expect(report?.reconciliation).toMatchObject({ purchasesRecorded: 1, ledgerLines: 1, missing: 0 });
  });
  it("estimates from the cheapest primary rate and steps aside when it has none", async () => {
    const s = await server();
    const a = { name: "A", street1: "—", city: "New York", state: "NY", zip: "10118", country: "US" }, parcel = { weightOz: 4, lengthIn: 7, widthIn: 5, heightIn: 1 };
    answer = () => ({ status: 201, body: shipment({ reference: "estimate" }) });
    expect(await s.estimateEasyPost(fakeDb(), { from: a, to: a, parcel })).toEqual({ amountUsd: 7.05, carrier: "USPS", service: "Ground Advantage" });
    expect(calls.some((c) => c.path.endsWith("/buy"))).toBe(false);
    answer = () => ({ status: 429, body: {} });
    expect(await s.estimateEasyPost(fakeDb(), { from: a, to: a, parcel })).toBeNull();
  });
  it("saves provider alerts with a severity the alerts table accepts", async () => {
    answer = () => "timeout";
    const s = await server();
    expect(await s.purchaseEasyPost(fakeDb(), ORDER, { shipmentId: "shp_test1", rateId: "rate_ga" }, 0, { provider: "USPS", servicelevel: { name: "Ground Advantage" } })).toBeNull();
    expect(state.tables["financial_integrity_alerts"]).toHaveLength(1);
  });
});

// ---- Signed notices ---------------------------------------------------------------------------------------------
describe("EasyPost tracking notices", () => {
  const SECRET = "easypost-fixture-secret";
  const TEST_SECRET = "easypost-test-fixture-secret";
  const notice = (over: Row = {}, result: Row = {}) => JSON.stringify({ description: "tracker.updated", mode: "production", ...over, result: { shipment_id: "shp_pkg1", tracking_code: "9400100000000000000000", status: "delivered", tracking_details: [{ status: "delivered", message: "Delivered", datetime: "2026-12-20T15:00:00Z", tracking_location: { city: "Mountain View", state: "CA" } }], ...result } });
  const post = async (raw: string, sign = true, signingSecret = JSON.parse(raw).mode === "test" ? TEST_SECRET : SECRET) => {
    const mod: any = await import("@/routes/api/public/hooks/easypost-tracking");
    return mod.Route.options.server.handlers.POST({ request: new Request("https://x.test/api/public/hooks/easypost-tracking", { method: "POST", body: raw, headers: sign ? { "x-hmac-signature": `hmac-sha256-hex=${createHmac("sha256", signingSecret).update(raw).digest("hex")}` } : {} }) });
  };
  beforeEach(() => {
    state.tables = { orders: [order({ tracking_number: "9400100000000000000000", label_transaction_id: "shp_pkg1", shipping_status: "label_created", first_scan_at: null, buyer_id: "b", order_number: "PB-1" })], shippo_webhook_events: [] };
    state.rpc = []; state.rpcError = null; state.missing = new Set(); process.env["EASYPOST_WEBHOOK_SECRET"] = TEST_SECRET;
    process.env["EASYPOST_PRODUCTION_WEBHOOK_SECRET"] = SECRET;
    // Real postage released on the app's own backend, and EasyPost's own record of the shipment says "delivered".
    process.env["EASYPOST_API_KEY"] = "EZAKfixture"; process.env["EASYPOST_LIVE_RELEASED"] = "true"; delete process.env["SUPABASE_URL"];
    record = { status: 200, body: { id: "shp_pkg1", mode: "production", tracking_code: "9400100000000000000000", tracker: { status: "delivered" } } };
    vi.stubGlobal("fetch", async () => { reads++; if (record === "timeout") throw new Error("timeout"); return new Response(JSON.stringify(record.body), { status: record.status }); });
    reads = 0;
    // The claim table refuses a second insert of the same key, as the real one does.
    const t = state.tables["shippo_webhook_events"]!; const push = t.push.bind(t);
    t.push = (row: Row) => { if (t.some((r) => r["event_key"] === row["event_key"])) throw new Error("dup"); return push({ ...row, claimed_at: new Date().toISOString() }); };
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env["EASYPOST_WEBHOOK_SECRET"]; delete process.env["EASYPOST_PRODUCTION_WEBHOOK_SECRET"]; delete process.env["EASYPOST_API_KEY"]; delete process.env["EASYPOST_LIVE_RELEASED"]; delete process.env["EASYPOST_TEST_API_KEY"]; });
  let record: { status: number; body: any } | "timeout"; let reads = 0;

  it("ignores a real-postage notice until the Owner has released real postage", async () => {
    delete process.env["EASYPOST_LIVE_RELEASED"]; process.env["EASYPOST_TEST_API_KEY"] = "EZTKfixture";
    const res = await post(notice());
    expect(await res.json()).toMatchObject({ ignored: "real postage is not released" });
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["orders"]![0]).toMatchObject({ shipping_status: "label_created" });
  });
  it("records a delivery only when EasyPost's own record confirms it", async () => {
    record = { status: 200, body: { id: "shp_pkg1", mode: "production", tracking_code: "9400100000000000000000", tracker: { status: "in_transit" } } };
    expect(await (await post(notice())).json()).toMatchObject({ ignored: "delivery not confirmed by the carrier record" });
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["financial_integrity_alerts"]).toEqual([expect.objectContaining({ kind: "tracking_notice_not_confirmed", severity: "warning" })]);
    // Another shipment's tracking number is not this order's delivery either.
    record = { status: 200, body: { id: "shp_pkg1", mode: "production", tracking_code: "9400100000000000009999", tracker: { status: "delivered" } } };
    expect(await (await post(notice())).json()).toMatchObject({ ignored: "delivery not confirmed by the carrier record" });
    expect(state.rpc).toHaveLength(0);
  });
  it("asks EasyPost to send the notice again when its record cannot be read", async () => {
    record = "timeout";
    expect((await post(notice())).status).toBe(500);
    record = { status: 503, body: {} };
    expect((await post(notice())).status).toBe(500);
    expect(state.rpc).toHaveLength(0);
  });
  it("records the same delivery notice once, however often it is sent", async () => {
    expect((await post(notice())).status).toBe(200);
    expect(await (await post(notice())).json()).toMatchObject({ duplicate: true });
    expect(state.rpc.filter((r) => r.name === "set_order_shipping_status")).toHaveLength(1);
  });
  it("does not read the carrier record for a scan that is not a delivery", async () => {
    const res = await post(notice({}, { status: "in_transit", tracking_details: [{ status: "in_transit", message: "Arrived at facility", datetime: "2026-12-20T09:00:00Z" }] }));
    expect(res.status).toBe(200);
    expect(reads).toBe(0);
    expect(state.rpc[0]?.args).toMatchObject({ _status: "shipped" });
  });
  it("refuses an oversized notice before reading it", async () => {
    expect((await post("x".repeat(600 * 1024), false, SECRET)).status).toBe(413);
  });
  it("refuses unsigned notices and any notice while no secret is stored", async () => {
    expect((await post(notice(), false)).status).toBe(401);
    delete process.env["EASYPOST_PRODUCTION_WEBHOOK_SECRET"];
    expect((await post(notice())).status).toBe(401);
    expect(state.rpc).toHaveLength(0);
  });
  it("records a real package delivery through the carrier step that starts the payout wait", async () => {
    const res = await post(notice());
    expect(res.status).toBe(200);
    expect(state.rpc).toEqual([{ name: "set_order_shipping_status", args: expect.objectContaining({ _order_id: ORDER, _status: "delivered", _source: "carrier_easypost" }) }]);
  });
  it("keeps a test-mode notice as a simulation that moves nothing", async () => {
    const res = await post(notice({ mode: "test" }));
    expect(await res.json()).toMatchObject({ simulated: true, deliveryEvidence: false });
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["shipment_events"]?.[0]).toMatchObject({ source: "easypost_simulation" });
  });
  it("refuses a production event signed with the test secret", async () => {
    expect((await post(notice(), true, TEST_SECRET)).status).toBe(401);
    expect(state.rpc).toHaveLength(0);
    expect(reads).toBe(0);
  });
  it("refuses a test event signed with the production secret", async () => {
    expect((await post(notice({ mode: "test" }), true, SECRET)).status).toBe(401);
    expect(state.rpc).toHaveLength(0);
    expect(reads).toBe(0);
  });
  it("preserves test authentication even when the production secret is missing", async () => {
    delete process.env["EASYPOST_PRODUCTION_WEBHOOK_SECRET"];
    expect(await (await post(notice({ mode: "test" }))).json()).toMatchObject({ simulated: true });
    expect(state.rpc).toHaveLength(0);
  });
  it("refuses events with an unknown or missing mode", async () => {
    expect((await post(notice({ mode: "unknown" }), true, TEST_SECRET)).status).toBe(400);
    expect((await post(notice({ mode: undefined }), true, TEST_SECRET)).status).toBe(400);
    expect(state.rpc).toHaveLength(0);
  });
  it("does not apply a test refund to production orders or seller earnings", async () => {
    const before = structuredClone(state.tables["orders"]);
    const raw = JSON.stringify({ description: "refund.successful", mode: "test", result: { shipment_id: "shp_pkg1", status: "refunded" } });
    expect(await (await post(raw)).json()).toMatchObject({ simulated: true, ignored: "test refund" });
    expect(state.tables["orders"]).toEqual(before);
    expect(state.tables["shipping_ledger"]).toBeUndefined();
    expect(state.rpc).toHaveLength(0);
  });
  it("ignores a notice for a label the order no longer uses", async () => {
    const res = await post(notice({}, { tracking_code: "9400199999999999999999" }));
    expect(await res.json()).toMatchObject({ ignored: "stale label" });
    expect(state.rpc).toHaveLength(0);
  });
  it("never treats a letter's delivery scan as delivery: no order step, no payout timer", async () => {
    state.tables["orders"] = [order()];
    state.tables["shipment_events"] = [{ order_id: ORDER, source: "easypost_envelope_postage", raw: { shipment_id: "shp_env1" }, created_at: "2026-12-19T12:00:00Z" }];
    const res = await post(notice({}, { shipment_id: "shp_env1", tracking_code: "0004020819210163340494043135100" }));
    expect(await res.json()).toMatchObject({ letter: true, deliveryEvidence: false });
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["orders"]![0]).toMatchObject({ shipping_status: "pending_shipment", status: "paid", tracking_number: null });
    expect(state.tables["shipment_events"]!.find((e) => e.source === "easypost_letter_scan")).toMatchObject({ tracking_status: "delivered", message: expect.stringMatching(/do not confirm delivery/) });
  });
  it("writes a confirmed refund to the ledger once", async () => {
    state.tables["shipping_ledger"] = [{ order_id: ORDER, seller_id: SELLER, environment: "production", kind: "postage_purchased", amount_cents: 705, funder: "platform", reference: "label:shp_pkg1" }];
    const raw = JSON.stringify({ description: "refund.successful", mode: "production", result: { shipment_id: "shp_pkg1", status: "refunded" } });
    expect((await post(raw)).status).toBe(200);
    expect(await (await post(raw)).json()).toMatchObject({ ledger: "already" });
    // The tracked label's cost record is settled too, so the refund never stays "requested".
    expect(state.rpc.filter((r) => r.name === "record_label_refund")[0]?.args).toMatchObject({ _transaction_id: "shp_pkg1", _status: "SUCCESS" });
    expect(state.tables["shipping_ledger"]!.filter((l) => l.kind === "postage_refunded")).toHaveLength(1);
    expect(state.tables["orders"]![0].label_refund_status).toBe("SUCCESS");
  });
});

describe('durable envelope purchase identity', () => {
  beforeEach(() => {
    calls.length = 0; state.tables = { orders: [order()], profiles: [{ id: SELLER, full_name: "Seller", address_line1: "350 5th Ave", address_city: "New York", address_state: "NY", address_zip: "10118", address_country: "US" }], user_roles: [{ user_id: SELLER, role: "owner" }] };
    state.rpc = []; state.rpcError = null; state.missing = new Set(["shipping_provider_settings"]);
    process.env['EASYPOST_TEST_API_KEY'] = 'EZTKfixture';
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const c = { method: init?.method ?? 'GET', path: String(url).replace('https://api.easypost.com/v2',''), body: init?.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      return Response.json(shipment({ postage_label: {label_url:'https://easypost.test/recovered.pdf'} }));
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env['EASYPOST_TEST_API_KEY']; });
  it('recovers purchased postage from the trusted attempt even when the final lifecycle event is missing', async () => {
    state.tables['shipment_events'] = [{order_id:ORDER,source:'easypost_envelope_attempt',created_at:'2026-12-26',raw:{shipment_id:'shp_test1',orders:[ORDER]}}];
    const s = await import('@/lib/shippingProviders.server');
    expect(await s.reprintEnvelopePostage(fakeDb(), SELLER, ORDER)).toMatchObject({ok:true,labelUrl:'https://easypost.test/recovered.pdf'});
    expect(await s.envelopePostagePrinted(fakeDb(), SELLER, [ORDER])).toEqual([ORDER]);
    expect(calls.every(c=>c.method==='GET')).toBe(true);
  });
});

describe('postage is not bought without a durable attempt', () => {
  it('stops before paying if the trusted purchase record cannot be saved', async () => {
    state.tables = { orders: [order()], profiles: [{id:SELLER,full_name:'Seller',address_line1:'350 5th Ave',address_city:'New York',address_state:'NY',address_zip:'10118',address_country:'US'}],user_roles:[{user_id:SELLER,role:'owner'}] };
    state.rpc = []; state.rpcError = null; state.missing = new Set(['shipping_provider_settings','shipment_events']); calls.length=0;
    process.env['EASYPOST_TEST_API_KEY']='EZTKfixture';
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { const path = String(url).replace('https://api.easypost.com/v2',''); calls.push({path,method:init?.method??'GET',body:null}); return Response.json(shipment({rates:[{id:'rate_first',carrier:'USPS',service:'First',rate:'1.07'}]})); });
    try {
      const s = await import('@/lib/shippingProviders.server');
      expect(await s.buyEnvelopePostage(fakeDb(), SELLER, envelope)).toMatchObject({ok:false,error:expect.stringContaining('Nothing was bought')});
      expect(calls.some(c=>c.path.endsWith('/buy'))).toBe(false);
    } finally { vi.unstubAllGlobals(); delete process.env['EASYPOST_TEST_API_KEY']; }
  });
});


describe("confirmed postage refund completion", () => {
  beforeEach(() => { state.tables = {}; state.missing.clear(); });
  it("releases only the matching unused tracked label and keeps a scanned label and newer replacement", async () => {
    state.tables.orders = [
      {id:'unused',label_transaction_id:'shp_old',first_scan_at:null,tracking_number:'old',label_purchase_started_at:'locked'},
      {id:'scanned',label_transaction_id:'shp_old',first_scan_at:'scan',tracking_number:'old'},
      {id:'replaced',label_transaction_id:'shp_new',first_scan_at:null,tracking_number:'new'},
    ];
    const db=fakeDb();
    for (const id of ['unused','scanned','replaced']) await releaseConfirmedTrackedRefund(db,id,'shp_old');
    expect(state.tables.orders[0]).toMatchObject({tracking_number:null,label_transaction_id:null,label_purchase_started_at:null,shipping_status:'pending_shipment'});
    expect(state.tables.orders[1]?.tracking_number).toBe('old');
    expect(state.tables.orders[2]?.tracking_number).toBe('new');
  });
  it("records one envelope SUCCESS and releases its purchase lock on replay", async () => {
    state.tables.orders=[{id:'letter',first_scan_at:null,tracking_number:null,label_purchase_started_at:'locked'}];
    state.tables.shipment_events=[{id:'a',created_at:'2026-01-01',order_id:'letter',source:'easypost_envelope_postage',raw:{shipment_id:'shp_letter'}}];
    const db=fakeDb(); await releaseConfirmedEnvelopeRefund(db,'shp_letter'); await releaseConfirmedEnvelopeRefund(db,'shp_letter');
    expect(state.tables.orders[0]?.label_purchase_started_at).toBeNull();
    expect(state.tables.shipment_events.filter(r=>r.source==='easypost_envelope_refund' && r.raw.status==='SUCCESS')).toHaveLength(1);
  });
  it("a delayed envelope refund cannot unlock newer postage", async () => {
    state.tables.orders=[{id:'letter',first_scan_at:null,tracking_number:null,label_purchase_started_at:'new-lock'}];
    state.tables.shipment_events=[{id:'a',created_at:'2026-01-01',order_id:'letter',source:'easypost_envelope_postage',raw:{shipment_id:'shp_old'}},
      {id:'b',created_at:'2026-01-02',order_id:'letter',source:'easypost_envelope_postage',raw:{shipment_id:'shp_new'}}];
    await releaseConfirmedEnvelopeRefund(fakeDb(),'shp_old');
    expect(state.tables.orders[0]?.label_purchase_started_at).toBe('new-lock');
  });
  it("a failed confirmation-history write leaves the duplicate-purchase lock intact", async () => {
    state.tables.orders=[{id:'letter',first_scan_at:null,tracking_number:null,label_purchase_started_at:'locked'}];
    state.tables.shipment_events=[{id:'a',created_at:'2026-01-01',order_id:'letter',source:'easypost_envelope_postage',raw:{shipment_id:'shp_letter'}}];
    const db=fakeDb(), original=db.from;
    db.from=(table:string)=>{const q=original(table);if(table==='shipment_events')q.insert=async()=>({error:{message:'failed'}});return q;};
    await expect(releaseConfirmedEnvelopeRefund(db,'shp_letter')).rejects.toThrow('replacement postage stays blocked');
    expect(state.tables.orders[0]?.label_purchase_started_at).toBe('locked');
  });
});
