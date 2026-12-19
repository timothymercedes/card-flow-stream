// EasyPost TEST-MODE run of the app's own shipping steps. Run: bun scripts/easypost-test-mode/run.ts
// Refuses to start with anything but a test key. Uses an in-memory stand-in for the database, so no order, label
// or ledger line in the real database is read or written. Test postage costs nothing and is not valid for mailing.
import { easyPost, easyPostKey } from "../../src/lib/easypost.server";
import { bindEasyPostRate, buyEnvelopePostage, orderLabelPlan, purchaseEasyPost, quoteEasyPostOrder, refundEasyPost, refundEnvelopePostage, reprintEnvelopePostage } from "../../src/lib/shippingProviders.server";
import { parseEasyPostRate } from "../../src/lib/shippingProviders";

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
        insert: async (row: Row) => { const t = (tables[table] ??= []); if (table === "shipping_ledger" && t.some((l) => l.order_id === row["order_id"] && l.kind === row["kind"] && l.reference === row["reference"])) return { error: { code: "23505" } }; t.push({ created_at: new Date(Date.now() + t.length).toISOString(), ...row }); return { error: null }; },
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

  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `${failed} OF ${results.length} CHECKS FAILED` : `ALL ${results.length} CHECKS PASSED (EasyPost test mode, ${new Date().toISOString()})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error("Run failed:", e instanceof Error ? e.message : e); process.exit(1); });
