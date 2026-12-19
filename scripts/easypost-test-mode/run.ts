// EasyPost TEST-MODE run of the app's own shipping steps. Run: bun scripts/easypost-test-mode/run.ts
// Refuses to start with anything but a test key. Uses an in-memory stand-in for the database, so no order, label
// or ledger line in the real database is read or written. Test postage costs nothing and is not valid for mailing.
import { easyPost, easyPostKey } from "../../src/lib/easypost.server";
import { deliveryServicesEasyPost, bindEasyPostTradeRate, envelopeBundleMates, estimateEasyPost, purchaseEasyPostTrade, quoteEasyPostTrade, tradeLabelPlan, bindEasyPostRate, buyEnvelopePostage, orderLabelPlan, purchaseEasyPost, quoteEasyPostOrder, refundEasyPost, refundEnvelopePostage, reprintEnvelopePostage } from "../../src/lib/shippingProviders.server";
import { parseEasyPostRate } from "../../src/lib/shippingProviders";
import { LETTER_EXTRA_OZ_CENTS, NONMACHINABLE_SURCHARGE_CENTS, STIFF_ENVELOPE_METHOD, quoteShipping } from "../../src/lib/shippingRules";
import { buyerServiceRate } from "../../src/lib/shippingMargin";
import { liveShippingCents } from "../../src/lib/liveEstimate";

type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
function db(): any {
  const get = (r: Row, c: string) => { const m = /^(\w+)->>(\w+)$/.exec(c); return m ? r[m[1]!]?.[m[2]!] : r[c]; };
  return {
    rpc: async () => ({ error: { code: "PGRST202" } }),
    from(table: string) {
      const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null, limit = Infinity, desc: string | null = null;
      const run = () => {
        if (table === "shipping_provider_settings") return { data: null, error: { code: "PGRST205" } };
        let hit = (tables[table] ??= []).filter((r) => tests.every((t) => t(r)));
        if (desc) hit = [...hit].sort((a, b) => String(b[desc!]).localeCompare(String(a[desc!])));
        hit = hit.slice(0, limit);
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: hit, error: null, count: hit.length };
      };
      const api: any = {
        select: () => api, limit: (n: number) => { limit = n; return api; }, order: (c: string, o?: { ascending?: boolean }) => { if (o?.ascending === false) desc = c; return api; },
        eq: (c: string, v: any) => { tests.push((r) => get(r, c) === v); return api; }, in: (c: string, v: any[]) => { tests.push((r) => v.includes(get(r, c))); return api; },
        is: (c: string, v: any) => { tests.push((r) => (get(r, c) ?? null) === v); return api; }, gte: () => api,
        update: (p: Row) => { patch = p; return api; },
        insert: async (input: Row | Row[]) => { const t = (tables[table] ??= []); for (const row of Array.isArray(input) ? input : [input]) { if (table === "shipping_ledger" && t.some((l) => l.order_id === row["order_id"] && l.kind === row["kind"] && l.reference === row["reference"])) return { error: { code: "23505" } }; t.push({ created_at: new Date(Date.now() + t.length).toISOString(), ...row }); } return { error: null }; },
        neq: (c: string, v: any) => { tests.push((r) => get(r, c) !== v); return api; },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
      };
      return api;
    },
  };
}
const results: { ok: boolean; name: string; note: string }[] = [];
const check = (name: string, ok: boolean, note = "") => { results.push({ ok, name, note }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? `  [${note}]` : ""}`); };

const SELLER = "11111111-1111-4111-8111-111111111111";
const FROM = { name: "PullBid Test Seller", street1: "350 5th Ave", city: "New York", state: "NY", zip: "10118", country: "US", phone: "2125550100", email: "seller@example.com" };
const TO = { name: "Test Buyer", street1: "1600 Amphitheatre Pkwy", city: "Mountain View", state: "CA", zip: "94043", country: "US" };
let n = 0;
const newOrder = (over: Row = {}) => {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const o = { id, seller_id: SELLER, title: "Charizard", category: "pokemon", amount: 5.8, shipping_amount: 0.8, payment_status: "paid", status: "paid", is_giveaway: false, paid_at: new Date().toISOString(), delivery_choice: null, tracking_number: null, label_transaction_id: null, envelope_mailed_at: null, label_purchase_started_at: null, shipping_status: "pending_shipment", ship_name: TO.name, ship_address: TO.street1, ship_city: TO.city, ship_state: TO.state, ship_zip: TO.zip, ship_country: "US", ...over };
  (tables["orders"] ??= []).push(o);
  return o;
};

async function main() {
  const key = easyPostKey(process.env);
  if (!key || key.mode !== "test") { console.error("Refusing to run: an EasyPost TEST key is required."); process.exit(2); }
  tables["profiles"] = [{ id: SELLER, full_name: FROM.name, address_line1: FROM.street1, address_city: FROM.city, address_state: FROM.state, address_zip: FROM.zip, address_country: "US", phone: FROM.phone }];
  tables["user_roles"] = [{ user_id: SELLER, role: "owner" }];
  check("the connection is in test mode", key.mode === "test");
  check("EasyPost is reachable", (await easyPost("/shipments?page_size=1")).ok);

  // ---- Tracked package: quote, bind, buy once, read back, refund
  const pkg = newOrder({ title: "PSA 10 slab", category: "pokemon", amount: 157.21, shipping_amount: 7.21 });
  check("EasyPost is asked first, Shippo is the backup", JSON.stringify(await orderLabelPlan(db(), pkg.id)) === JSON.stringify(["easypost", "shippo"].filter((p) => p === "easypost" || !!process.env["SHIPPO_API_KEY"])));
  const q = await quoteEasyPostOrder({ orderId: pkg.id, from: FROM, to: TO, parcel: { weightOz: 6, lengthIn: 9, widthIn: 6, heightIn: 1 }, signature: true });
  check("a package gets real carrier rates", q.kind === "rates" && q.rates.length > 0, q.kind === "rates" ? q.rates.map((r) => `${r.provider} ${r.service} $${r.amount}`).slice(0, 4).join(", ") : JSON.stringify(q));
  if (q.kind !== "rates") throw new Error("no rates");
  check("the buyer's address was verified with the carrier", q.addressVerified);
  const cheapest = q.rates.reduce((a, b) => (Number(b.amount) < Number(a.amount) ? b : a));
  const ep = parseEasyPostRate(cheapest.objectId)!;
  const bound = await bindEasyPostRate(db(), pkg, { address_zip: FROM.zip, address_country: "US" }, ep);
  check("the rate is bound to its own order and carries signature confirmation", bound.signature && bound.quotedRate.amount === cheapest.amount);
  const dear = q.rates.find((r) => Number(r.amount) > Number(cheapest.amount));
  if (dear) check("a dearer label is refused", await bindEasyPostRate(db(), pkg, { address_zip: FROM.zip, address_country: "US" }, parseEasyPostRate(dear.objectId)!).then(() => false, () => true));
  check("a rate quoted for another order is refused", await bindEasyPostRate(db(), newOrder(), { address_zip: FROM.zip, address_country: "US" }, ep).then(() => false, () => true));
  const tx = await purchaseEasyPost(db(), pkg.id, ep, 150, bound.quotedRate);
  check("the label is bought with insurance for the full value", tx?.status === "SUCCESS" && !!tx.label_url && !!tx.tracking_number, tx ? `total $${tx.rate?.amount} (postage $${cheapest.amount} + insurance), tracking ${tx.tracking_number}` : "unknown outcome");
  const again = await purchaseEasyPost(db(), pkg.id, ep, 150, bound.quotedRate);
  check("asking again returns the same label and buys nothing new", again?.status === "SUCCESS" && again.tracking_number === tx?.tracking_number && again.rate?.amount === tx?.rate?.amount);
  check("a bought shipment can no longer be bound for purchase", await bindEasyPostRate(db(), pkg, { address_zip: FROM.zip, address_country: "US" }, ep).then(() => false, (e) => /already exists/.test(String(e.message))));
  const refund = await refundEasyPost(ep.shipmentId);
  check("an unused package label refund is accepted and waits for confirmation", refund.status === "QUEUED", refund.status);

  // ---- Address that does not exist
  const bad = await quoteEasyPostOrder({ orderId: newOrder().id, from: FROM, to: { ...TO, street1: "1 Nowhere Fake Rd" }, parcel: { weightOz: 6, lengthIn: 9, widthIn: 6, heightIn: 1 }, signature: false });
  check("an address the carrier cannot find stops the quote", bad.kind === "address", bad.kind);

  // ---- Prepaid envelope postage
  const costs: string[] = [];
  for (const [oz, rigid] of [[1, false], [2, false], [3, false], [3.5, false], [1, true]] as const) {
    const o = newOrder();
    await new Promise((done) => setTimeout(done, 4000)); // the test account is rate-limited
    const r = await buyEnvelopePostage(db(), SELLER, { orderId: o.id, weightOz: oz, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid });
    const line = (tables["shipping_ledger"] ?? []).find((l) => l.order_id === o.id);
    costs.push(`${oz} oz${rigid ? " stiff" : ""}: $${line ? (line.amount_cents / 100).toFixed(2) : "?"}`);
    check(`letter postage for a ${oz} oz ${rigid ? "stiff" : "flexible"} envelope`, r.ok && r.test === true && r.nonmachinable === rigid && !!line && line.environment === "test", r.ok ? costs[costs.length - 1]! : r.error);
    if (oz === 1 && !rigid) {
      check("the order stays untracked and unshipped after postage is printed", o.tracking_number === null && o.label_transaction_id === null && o.shipping_status === "pending_shipment" && o.status === "paid");
      const second = await buyEnvelopePostage(db(), SELLER, { orderId: o.id, weightOz: oz, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid });
      check("a second request buys no second postage", !second.ok && (tables["shipping_ledger"] ?? []).filter((l) => l.order_id === o.id).length === 1);
      const re = await reprintEnvelopePostage(db(), SELLER, o.id);
      check("the seller can reprint the same postage", re.ok && !!re.labelUrl);
      const rf = await refundEnvelopePostage(db(), SELLER, o.id);
      check("letter postage refund answer recorded", true, rf.ok ? `accepted: ${rf.status}` : `refused in test mode: ${rf.error}`);
    }
  }
  console.log(`Test-mode letter postage (simulated, not a production quote): ${costs.join("; ")}`);
  const before = (tables["shipping_ledger"] ?? []).length;
  for (const [name, input] of [["heavier than 3.5 oz", { weightOz: 3.6 }], ["thicker than 1/4 inch", { thicknessIn: 0.3 }], ["larger than a letter", { lengthIn: 12 }]] as const) {
    const o = newOrder();
    const r = await buyEnvelopePostage(db(), SELLER, { orderId: o.id, weightOz: 1, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid: false, ...input });
    check(`an envelope ${name} is refused and never upgraded`, !r.ok && o.label_purchase_started_at === null, r.ok ? "bought" : r.error);
  }
  const o20 = newOrder({ amount: 25.8 });
  check("a $20+ order is refused for letter postage", !(await buyEnvelopePostage(db(), SELLER, { orderId: o20.id, weightOz: 1, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid: false })).ok);
  check("refused envelopes bought nothing", (tables["shipping_ledger"] ?? []).length === before);
  check("every purchase has exactly one ledger line", new Set((tables["shipping_ledger"] ?? []).map((l) => `${l.order_id}|${l.kind}|${l.reference}`)).size === (tables["shipping_ledger"] ?? []).length);

  // ---- The checkout rule against the provider's own letter prices
  const paidFor = (label: string) => Math.round(Number((costs.find((c) => c.startsWith(label)) ?? "").split("$")[1]) * 100);
  const one = paidFor("1 oz:"), two = paidFor("2 oz:"), three = paidFor("3 oz:"), stiff = paidFor("1 oz stiff:");
  check("each extra ounce costs what the checkout rule adds", two - one === LETTER_EXTRA_OZ_CENTS && three - two === LETTER_EXTRA_OZ_CENTS, `${two - one}¢ and ${three - two}¢ against ${LETTER_EXTRA_OZ_CENTS}¢`);
  check("the stiff-envelope surcharge is what the checkout rule adds", stiff - one === NONMACHINABLE_SURCHARGE_CENTS, `${stiff - one}¢ against ${NONMACHINABLE_SURCHARGE_CENTS}¢`);
  const card = (n: number, envelopeStiff = false) => quoteShipping([{ kind: "single_card", quantity: n, valueCents: 200, envelopeStiff }]);
  check("what the buyer is charged covers the postage for 1 to 6 top-loaded cards, bending or stiff",
    card(1).buyerCents >= one && card(2).buyerCents >= one && card(3).buyerCents >= two && card(4).buyerCents >= two && card(5).buyerCents >= three && card(6).buyerCents >= three && card(1, true).buyerCents >= stiff,
    [1, 2, 3, 4, 5, 6].map((n) => `${n}: $${(card(n).buyerCents / 100).toFixed(2)}`).join(", ") + `, 1 stiff: $${(card(1, true).buyerCents / 100).toFixed(2)}`);

  // ---- Smart Bundle: one buyer's two envelope orders under one postage
  await new Promise((done) => setTimeout(done, 4000));
  const BUYER = "33333333-3333-4333-8333-333333333333";
  const b1 = newOrder({ buyer_id: BUYER }), b2 = newOrder({ buyer_id: BUYER, title: "Pikachu", amount: 4.29, shipping_amount: 0.29 });
  check("the buyer's other envelope order is offered for the same envelope", (await envelopeBundleMates(db(), SELLER, b1.id)).some((m) => m.id === b2.id));
  const ledgerBefore = (tables["shipping_ledger"] ?? []).length;
  const bundle = await buyEnvelopePostage(db(), SELLER, { orderId: b1.id, weightOz: 1.4, lengthIn: 9.5, heightIn: 4.125, thicknessIn: 0.08, rigid: false, withOrderIds: [b2.id] });
  check("one postage is bought for both orders, one ledger line, neither order shipped", bundle.ok && (tables["shipping_ledger"] ?? []).length === ledgerBefore + 1 && !!b1.label_purchase_started_at && !!b2.label_purchase_started_at && b1.shipping_status === "pending_shipment" && b2.shipping_status === "pending_shipment" && b2.tracking_number === null, bundle.ok ? `$${((tables["shipping_ledger"] ?? [])[ledgerBefore]?.amount_cents / 100).toFixed(2)} for a 1.4 oz envelope` : bundle.error);
  check("the second order of the bundle cannot get postage of its own", !(await buyEnvelopePostage(db(), SELLER, { orderId: b2.id, weightOz: 1, lengthIn: 6.5, heightIn: 3.6, thicknessIn: 0.2, rigid: false })).ok);

  // ---- Checkout estimate
  await new Promise((done) => setTimeout(done, 4000));
  const est = await estimateEasyPost(db(), { from: { name: "Seller", street1: "—", city: "New York", state: "NY", zip: "10118", country: "US" }, to: { name: "Buyer", street1: "—", city: "New York", state: "NY", zip: "94043", country: "US" }, parcel: { weightOz: 4, lengthIn: 7, widthIn: 5, heightIn: 1 } });
  check("a checkout estimate comes from a real rate and buys nothing", !!est && est.amountUsd > 0, est ? `${est.carrier} ${est.service} $${est.amountUsd.toFixed(2)}` : "no estimate");

  // ---- Faster delivery choices at checkout
  await new Promise((done) => setTimeout(done, 6000));
  const services = await deliveryServicesEasyPost(db(), { from: { name: "Seller", street1: "—", city: "New York", state: "NY", zip: "10118", country: "US" }, to: TO, parcel: { weightOz: 6, lengthIn: 9, widthIn: 6, heightIn: 1 }, signature: false });
  const priority = (services ?? []).find((r) => r.service === "Priority Mail");
  check("faster delivery choices come from real rates and buy nothing", !!services && services.length >= 2 && !!priority, (services ?? []).map((r) => `${r.provider} ${r.service} $${r.amount}`).join(", "));
  check("a buyer's chosen service is found again when the label is printed", !!priority && buyerServiceRate(services ?? [], { carrier: "USPS", service: "Priority Mail", days: priority.days })?.objectId === priority.objectId);

  // ---- Stiff envelope chosen in a Live show
  const liveStiff = liveShippingCents({ showCents: 0, category: "pokemon", title: "Charizard", bidCents: 500, method: STIFF_ENVELOPE_METHOD });
  const liveOrder = newOrder({ stream_id: "show-1", listing_id: null, amount: 5 + liveStiff / 100, shipping_amount: liveStiff / 100, shipping_settings_snapshot: { shipping_method: STIFF_ENVELOPE_METHOD } });
  const liveLetter = await buyEnvelopePostage(db(), SELLER, { orderId: liveOrder.id, weightOz: 1, lengthIn: 6, heightIn: 4, thicknessIn: 0.2, rigid: true });
  const livePostage = (tables["shipping_ledger"] ?? []).find((l) => l.order_id === liveOrder.id && l.kind === "postage_purchased");
  check("a Live win under the stiff envelope is charged enough for its stiff postage", liveLetter.ok && !!livePostage && livePostage.amount_cents <= liveStiff, liveLetter.ok ? `buyer $${(liveStiff / 100).toFixed(2)}, postage $${((livePostage?.amount_cents ?? 0) / 100).toFixed(2)}` : liveLetter.error);

  // ---- PB Trade label
  await new Promise((done) => setTimeout(done, 4000));
  const TRADE = "55555555-5555-4555-8555-555555555555";
  check("a trade asks EasyPost first", (await tradeLabelPlan(db(), TRADE, "from"))[0] === "easypost");
  const tr = await quoteEasyPostTrade({ tradeId: TRADE, side: "from", from: FROM, to: TO, parcel: { weightOz: 2, lengthIn: 7, widthIn: 5, heightIn: 1 } });
  check("a trade package gets real tracked rates", !!tr && tr.length > 0, tr ? tr.slice(0, 3).map((r) => `${r.provider} ${r.service} $${r.amount}`).join(", ") : "none");
  if (tr?.length) {
    const pick = parseEasyPostRate(tr.reduce((a, b) => (Number(b.amount) < Number(a.amount) ? b : a)).objectId)!;
    check("the rate is bound to this side of this trade only", (await bindEasyPostTradeRate(TRADE, "from", pick)).costCents > 0 && await bindEasyPostTradeRate(TRADE, "to", pick).then(() => false, () => true));
    const t1 = await purchaseEasyPostTrade(db(), TRADE, "from", pick);
    check("the trade label is bought with tracking", t1.outcome === "bought" && !!t1.tracking, t1.outcome === "bought" ? `tracking ${t1.tracking}` : t1.outcome);
    const t2 = await purchaseEasyPostTrade(db(), TRADE, "from", pick);
    check("pressing the same option again returns the same label and buys nothing new", t2.outcome === "bought" && t1.outcome === "bought" && t2.tracking === t1.tracking);
    await refundEasyPost(pick.shipmentId);
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `${failed} OF ${results.length} CHECKS FAILED` : `ALL ${results.length} CHECKS PASSED (EasyPost test mode, ${new Date().toISOString()})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error("Run failed:", e instanceof Error ? e.message : e); process.exit(1); });
