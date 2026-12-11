// The app's real server code against the rehearsed database, through a private data service. Started only by run.sh (APP_TEST=1).
import { createHmac } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import * as pc from "../../src/lib/pickupCenter.server";
import { pickupStep } from "../../src/lib/pickupCenter";
import { confirmPickupHandoff, readPickupHandoffs } from "../../src/lib/pickupHandoff.server";
import * as ps from "../../src/lib/pickupSelling.server";
import type { PickupTaxApi } from "../../src/lib/pickupTax.server";

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })), body = b64(JSON.stringify({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 600 }));
const jwt = `${head}.${body}.${createHmac("sha256", process.env["PICKUP_TEST_JWT_SECRET"]!).update(`${head}.${body}`).digest("base64url")}`;
const db: any = new PostgrestClient(process.env["PICKUP_TEST_URL"]!, { headers: { Authorization: `Bearer ${jwt}` } });
const u = (k: number) => `00000000-0000-0000-0000-${String(k).padStart(12, "0")}`;
const OWNER = u(1), ADMIN = u(2), SELLER = u(7001), BUYER = u(7002), OTHER = u(7003), ORDER = u(7100), ORDER2 = u(7101), ORDER3 = u(7102);
let failed = 0;
const check = (name: string, ok: unknown) => { if (ok) console.log(`PASS: app: ${name}`); else { failed++; console.log(`FAIL: app: ${name}`); } };
const must = async (q: PromiseLike<{ error: any }>) => { const r = await q; if (r.error) throw new Error(`setup: ${r.error.message}`); return r as any; };
const near = { latitude: 42.8867, longitude: -78.8784, accuracyM: 10, readingAt: new Date().toISOString() };
const place = { latitude: 42.8864, longitude: -78.8784, address: "1 Test Plaza, Buffalo NY" };

await must(db.from("profiles").insert([SELLER, BUYER, OTHER].map((id) => ({ id, id_status: "approved" }))));
const order = (id: string) => ({ id, seller_id: SELLER, buyer_id: BUYER, amount: 200, shipping_amount: 0, seller_payout_amount: 180, tracking_number: null, shipping_status: "pending_shipment", title: "Rehearsal item" });
await must(db.from("orders").insert([order(ORDER), order(ORDER2), order(ORDER3)]));
await must(db.rpc("set_pickup_protection_settings", { _actor: OWNER, _patch: { enabled: true }, _reason: "app-flow setup" }));
const placeId = (await must(db.rpc("pickup_place_save", { _seller: SELLER, _id: null, _label: "Shop", _address: "1 Test Plaza", _city: "Buffalo", _state: "NY", _postal_code: "14201", _country: "US", _lat: 42.8864, _lng: -78.8784, _area_label: "Downtown Buffalo, NY" }))).data as string;
for (const o of [ORDER, ORDER2, ORDER3]) await must(db.rpc("pickup_lock_place", { _order_id: o, _place_id: placeId, _tax_cents: 1750, _tax_provider: "stripe_tax", _tax_reference: `taxcalc_app_${o}`, _tax_jurisdiction: "US-NY" }));
await must(db.rpc("pickup_begin", { _order_id: ORDER, _merchandise_cents: 20000, _fee_cents: 400, _policy_version: "v1_2026", _accepted_at: new Date().toISOString() }));
await must(db.rpc("pickup_begin", { _order_id: ORDER2, _merchandise_cents: 20000, _fee_cents: 400, _policy_version: "v1_2026", _accepted_at: new Date().toISOString() }));

const st = await pc.programmeState(db);
check("the screens see the programme as installed and on", st.installed && st.enabled);
let mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === ORDER);
check("the buyer sees the new pickup with the $4.00 fee and scheduling as the next step", mine.length === 1 && mine[0]!.role === "buyer" && mine[0]!.protectionFeeCents === 400 && pickupStep(mine[0]!) === "schedule");
check("someone else sees none of it", (await pc.listPickups(db, OTHER)).pickups.length === 0);
check("someone else cannot propose a time on it", (await pc.proposeAppointment(db, OTHER, ORDER, new Date(Date.now() + 2 * 864e5).toISOString(), place)).ok === false);
check("the seller proposes a time and place", (await pc.proposeAppointment(db, SELLER, ORDER, new Date(Date.now() + 2 * 864e5).toISOString(), place)).ok);
mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === ORDER);
check("the buyer is asked to answer the proposal", pickupStep(mine[0]!) === "answer" && !JSON.stringify(mine).includes("Test Plaza"));
check("the buyer accepts it", (await pc.answerAppointment(db, BUYER, mine[0]!.proposal!.id, true, null)).ok);
mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === ORDER);
check("the next step is the live check, and the list never carries the address", pickupStep(mine[0]!) === "live_check" && !JSON.stringify(mine).includes("Test Plaza"));
let adr = await pc.meetingAddress(db, BUYER, ORDER);
check("the address is refused before the live check", adr.ok && adr.available === false && adr.reason === "liveness_required");
await must(db.rpc("pickup_record_liveness", { _order_id: ORDER, _user: SELLER, _provider: "rehearsal", _reference: "s" }));
await must(db.rpc("pickup_record_liveness", { _order_id: ORDER, _user: BUYER, _provider: "rehearsal", _reference: "b" }));
adr = await pc.meetingAddress(db, BUYER, ORDER);
check("the address is refused two days early", adr.ok && adr.available === false && adr.reason === "too_early");
await must(db.from("order_pickup_appointments").update({ starts_at: new Date(Date.now() + 5 * 60000).toISOString() }).eq("id", mine[0]!.appointment!.id));
adr = await pc.meetingAddress(db, BUYER, ORDER);
check("the address is shown inside the last 10 minutes", adr.ok && adr.available === true && adr.address === "1 Test Plaza, Buffalo NY 14201");
check("an outsider is refused the address", (await pc.meetingAddress(db, OTHER, ORDER)).ok === false);
const far = await pc.checkIn(db, BUYER, ORDER, { ...near, latitude: 42.9 });
check("a check-in from far away is refused", far.ok && !far.arrived && far.reason === "too_far");
check("the buyer cannot accept before both have arrived", (await pc.acceptItem(db, BUYER, ORDER)).ok === false);
const a1 = await pc.checkIn(db, BUYER, ORDER, near), a2 = await pc.checkIn(db, SELLER, ORDER, near);
check("both arrive within 300 feet", a1.ok && a1.arrived && a2.ok && a2.arrived);
check("the seller cannot press Accept Item", (await pc.acceptItem(db, SELLER, ORDER)).ok === false);
const sa = await pc.safetyAnswer(db, BUYER, ORDER, "okay", null), sr = await pc.safetyAnswer(db, SELLER, ORDER, "ready", null);
check("either person can answer a safety check-in through the app; \"okay\" and \"ready\" pause nothing", sa.ok && sa.next === "none" && sr.ok && sr.next === "handover"
  && (await pc.listPickups(db, BUYER)).pickups.find((p) => p.orderId === ORDER)?.holdReason === null);
check("an outsider cannot answer a check-in on someone else's pickup", (await pc.safetyAnswer(db, OTHER, ORDER, "okay", null)).ok === false);
check("no check-in is waiting before the first ten minutes have passed", (await pc.listPickups(db, BUYER)).pickups.find((p) => p.orderId === ORDER)?.safetyCheck === null);
mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === ORDER);
check("the buyer is asked to inspect", pickupStep(mine[0]!) === "inspect");
check("no code exists before acceptance", (await readPickupHandoffs(db, BUYER, [ORDER]))[0]?.code == null);
check("the buyer accepts the item", (await pc.acceptItem(db, BUYER, ORDER)).ok);
const code = (await readPickupHandoffs(db, BUYER, [ORDER]))[0]?.code ?? "";
check("the code goes to the buyer only", /^\d{6}$/.test(code) && (await readPickupHandoffs(db, SELLER, [ORDER]))[0]?.code == null);
const wrong = await confirmPickupHandoff(db, SELLER, ORDER, String((Number(code) + 1) % 1000000).padStart(6, "0"), Date.now());
check("a wrong code is refused", wrong.ok === false);
check("the buyer cannot complete it alone", (await confirmPickupHandoff(db, BUYER, ORDER, code, Date.now())).ok === false);
const done = await confirmPickupHandoff(db, SELLER, ORDER, code, Date.now());
const o = (await must(db.from("orders").select("status,payout_eligible_at").eq("id", ORDER))).data[0];
const hrs = (Date.parse(o.payout_eligible_at) - Date.now()) / 36e5;
check("the right code completes it once and starts the four-hour countdown", done.ok && o.status === "delivered" && hrs > 3.9 && hrs < 4.1);
mine = (await pc.listPickups(db, SELLER)).pickups.filter((p) => p.orderId === ORDER);
check("both people now see it complete, and the address is gone", pickupStep(mine[0]!) === "complete" && (await pc.meetingAddress(db, SELLER, ORDER) as any).available === false);

const w = await pc.readWallet(db, BUYER);
check("a wallet with no compensation shows zero and no entries", w.state.installed && w.availableCents === 0 && w.entries.length === 0);
const sw = await pc.readWallet(db, u(11));
check("a compensated seller's wallet equals the sum of its own entries", sw.entries.length > 0 && sw.creditedCents > 0 && sw.availableCents === sw.entries.reduce((s, e) => s + e.availableCents, 0) && sw.reservedCents === sw.entries.reduce((s, e) => s + e.reservedCents, 0));
const debt = await pc.readSellerDebt(db, SELLER);
check("a seller with no debt owes nothing and can withdraw", debt.owedCents === 0 && !debt.withdrawalsLocked);

const forbidden = async (f: () => Promise<unknown>) => { try { await f(); return false; } catch (e) { return (e as Error).message === "forbidden"; } };
check("members cannot open the staff queue or Owner finance", await forbidden(() => pc.staffOverview(db, BUYER)) && await forbidden(() => pc.ownerFinance(db, BUYER)));
check("an Admin cannot open Owner finance, change settings or record a withdrawal", await forbidden(() => pc.ownerFinance(db, ADMIN)) && await forbidden(() => pc.ownerSetSettings(db, ADMIN, { fee_bps: 1 }, "x")) && await forbidden(() => pc.ownerRecordFundOutflow(db, ADMIN, "owner_withdrawal", 1, "x", "k")));
const so = await pc.staffOverview(db, ADMIN);
check("an Admin sees the cases, penalties and strikes the rehearsal produced", so.cases.length > 0 && so.penalties.length > 0 && so.strikes.length > 0);
const fin = await pc.ownerFinance(db, OWNER);
check("the Owner's fund figure equals the sum of its ledger", fin.fund["balance_cents"] === fin.fundEntries.reduce((s, e) => s + e.amountCents, 0));
check("every cent of wallet credit came from a collected penalty, and what members hold never exceeds it", fin.totals["wallet_credited_cents"] === fin.totals["penalties_compensated_cents"] && fin.totals["wallet_available_cents"]! + fin.totals["wallet_reserved_cents"]! <= fin.totals["wallet_credited_cents"]! + fin.totals["wallet_restored_cents"]!);
check("penalty money is split with nothing lost", fin.totals["penalties_collected_cents"] === fin.totals["penalties_compensated_cents"]! + fin.totals["penalties_revenue_cents"]!);
check("the Owner cannot withdraw more than the fund holds", (await pc.ownerRecordFundOutflow(db, OWNER, "owner_withdrawal", 99999999, "too much", "app-w1")).ok === false);


// ── Selling with pickup: private places, listing options, Explore Nearby, the fixed and taxed place, staff steps
const S2 = u(7010), B2 = u(7011), L1 = u(7200), L2 = u(7201), O4 = u(7110), O5 = u(7111);
await must(db.from("profiles").insert([S2, B2].map((id) => ({ id, id_status: "approved" }))));
await must(db.from("listings").insert([{ id: L1, seller_id: S2, title: "Pickup listing" }, { id: L2, seller_id: SELLER, title: "Someone else's" }]));
const saved = await ps.savePlace(db, S2, { id: null, label: "Shop", address: "77 Elm Street", city: "Buffalo", state: "NY", postalCode: "14216", latitude: 42.9, longitude: -78.87, areaLabel: "North Buffalo, NY" });
check("a seller saves a private pickup place", saved.ok && (await ps.listPlaces(db, S2)).places.length === 1 && (await ps.listPlaces(db, B2)).places.length === 0);
const pid = saved.ok ? saved.id : "";
check("a place outside the rules is refused with a plain message", (await ps.savePlace(db, S2, { id: null, label: null, address: "77 Elm Street", city: "Buffalo", state: "NY", postalCode: "14216", latitude: 42.9, longitude: -78.87, areaLabel: "By 77 Elm Street" })).ok === false);
check("the seller cannot offer pickup on someone else's listing", (await ps.setListingPickup(db, S2, L2, "both", pid)).ok === false);
check("the seller offers shipping or pickup on their own listing", (await ps.setListingPickup(db, S2, L1, "both", pid)).ok);
const pub = await ps.listingPickupPublic(db, [L1, L2]);
check("shoppers see 'pickup offered' and the public area only", pub[L1]?.mode === "both" && pub[L1]?.areaLabel === "North Buffalo, NY" && !pub[L2] && !/Elm|42\.9|78\.87/.test(JSON.stringify(pub)));
const nb = await ps.exploreNearby(db, { latitude: 42.92, longitude: -78.87, radiusMiles: 25, limit: 24, offset: 0 });
check("Explore Nearby lists it two miles away, with no address or map position", nb.open && nb.items.some((i) => i.listingId === L1 && i.distanceMiles === 2) && !/Elm|42\.9|78\.87/.test(JSON.stringify(nb)));
{ const z = await ps.findArea(db, "14216"); check("city and ZIP search answers through the app with a public place only", z.open && z.areas[0]?.label === "ZIP 14216" && Object.keys(z.areas[0] ?? {}).sort().join() === "label,latitude,longitude");
  const c = await ps.findArea(db, "Buffalo, NY"); const near = c.areas[0] ? await ps.exploreNearby(db, { latitude: c.areas[0].latitude, longitude: c.areas[0].longitude, radiusMiles: 25, limit: 24, offset: 0 }) : { items: [] as { listingId: string }[] };
  check("searching a city shows that city's pickups", c.areas[0]?.label === "Buffalo, NY" && near.items.some((i) => i.listingId === L1)); }
check("Explore Nearby shows nothing far away", !(await ps.exploreNearby(db, { latitude: 44.5, longitude: -78.87, radiusMiles: 25, limit: 24, offset: 0 })).items.some((i) => i.listingId === L1));
await must(db.from("orders").insert([{ ...order(O4), seller_id: S2, buyer_id: B2, amount: 40 }, { ...order(O5), seller_id: S2, buyer_id: B2, payment_status: "awaiting_payment", amount: 40 }]));
let asked: any = null;
const taxApi = (answer: "ok" | "none" | "down"): PickupTaxApi => ({ calculations: { create: async (p) => {
  asked = p; if (answer === "down") throw new Error("down");
  return answer === "ok"
    ? { id: "taxcalc_app_1", livemode: false, currency: "usd", tax_amount_exclusive: 350, line_items: { data: [{ amount_tax: 350, tax_breakdown: [{ amount: 160, taxability_reason: "standard_rated", jurisdiction: { display_name: "New York" } }, { amount: 190, taxability_reason: "standard_rated", jurisdiction: { display_name: "Erie County" } }] }] } }
    : { id: "taxcalc_app_0", livemode: false, currency: "usd", tax_amount_exclusive: 0, line_items: { data: [{ amount_tax: 0, tax_breakdown: [{ amount: 0, taxability_reason: "not_collecting" }] }] } };
} } });
const q1 = await ps.fixPickupPlaceAndTax(db, taxApi("ok"), { orderId: O4, listingId: L1, merchandiseCents: 4000, environment: "sandbox" });
check("pickup checkout: $40.00 item + $0.80 protection fee + $3.50 tax for the exact address, no shipping", q1.ok && q1.protectionFeeCents === 80 && q1.taxCents === 350 && q1.shippingCents === 0 && q1.subtotalCents === 4430);
check("the tax service was asked about the seller's street address, and the buyer's answer carries amounts only", asked?.customer_details?.address?.line1 === "77 Elm Street" && asked?.customer_details?.address?.postal_code === "14216" && !/Elm|14216|42\.9/.test(JSON.stringify(q1)));
const fixedRow = await db.from("order_pickup_places").select("tax_cents,tax_reference,tax_provider,address").eq("order_id", O4).maybeSingle();
check("the place and the tax answer are fixed on the order", fixedRow.data?.tax_cents === 350 && fixedRow.data?.tax_reference === "taxcalc_app_1" && fixedRow.data?.tax_provider === "stripe_tax" && fixedRow.data?.address === "77 Elm Street");
const q2 = await ps.fixPickupPlaceAndTax(db, taxApi("none"), { orderId: O5, listingId: L1, merchandiseCents: 4000, environment: "sandbox" });
const q3 = await ps.fixPickupPlaceAndTax(db, taxApi("down"), { orderId: O5, listingId: L1, merchandiseCents: 4000, environment: "sandbox" });
const none5 = await db.from("order_pickup_places").select("order_id").eq("order_id", O5);
check("when tax cannot be worked out for the address, checkout stops and nothing is fixed (no estimate)", q2.ok === false && q2.reason === "not_set_up" && q3.ok === false && q3.reason === "tax_unavailable" && (none5.data ?? []).length === 0);
check("an item without pickup cannot go through pickup checkout", (await ps.fixPickupPlaceAndTax(db, taxApi("ok"), { orderId: O5, listingId: L2, merchandiseCents: 4000, environment: "sandbox" })).ok === false);
await must(db.rpc("pickup_begin", { _order_id: O4, _merchandise_cents: 4000, _fee_cents: 80, _policy_version: "v1_2026", _accepted_at: new Date().toISOString() }));
check("the seller proposes a time without typing an address: the fixed place is used", (await pc.proposeAppointment(db, S2, O4, new Date(Date.now() + 2 * 864e5).toISOString(), null)).ok);
check("the seller cannot move the meeting place after payment", (await pc.proposeAppointment(db, S2, O4, new Date(Date.now() + 3 * 864e5).toISOString(), { latitude: 42.1292, longitude: -80.0851, address: "900 Moved Avenue, Erie PA" })).ok === false);
const prop4 = (await pc.listPickups(db, B2)).pickups.find((p) => p.orderId === O4)!;
check("the buyer accepts the time", (await pc.answerAppointment(db, B2, prop4.proposal!.id, true, null)).ok);
const again = (when: number) => pc.proposeAppointment(db, B2, O4, new Date(Date.now() + when * 864e5).toISOString(), null);
const first = await again(3); const p2 = (await pc.listPickups(db, S2)).pickups.find((p) => p.orderId === O4)!;
check("the buyer uses the one free reschedule", first.ok && (await pc.answerAppointment(db, S2, p2.proposal!.id, true, null)).ok);
check("a second reschedule is refused", (await again(4)).ok === false);
check("a member cannot approve a reschedule; an Admin can, with a reason", await ps.grantReschedule(db, B2, O4, B2, "please", false).then(() => false, () => true)
  && (await ps.grantReschedule(db, ADMIN, O4, B2, "", false)).ok === false && (await ps.grantReschedule(db, ADMIN, O4, B2, "Hospital visit", false)).ok);
check("with the approval the buyer can propose again", (await again(4)).ok);
check("a member cannot require a new ID check; an Admin can", await ps.requireReverification(db, B2, S2, "fraud_suspected", "x").then(() => false, () => true)
  && (await ps.requireReverification(db, ADMIN, S2, "fraud_suspected", "Document mismatch")).ok && (await ps.identityReason(db, S2)) === "fraud_suspected");
check("that seller's listing leaves Explore Nearby at once", !(await ps.exploreNearby(db, { latitude: 42.92, longitude: -78.87, radiusMiles: 25, limit: 24, offset: 0 })).items.some((i) => i.listingId === L1));

check("the Owner switches the programme off with a reason", (await pc.ownerSetSettings(db, OWNER, { enabled: false }, "app rehearsal")).ok);
const off = await pc.proposeAppointment(db, SELLER, ORDER2, new Date(Date.now() + 864e5).toISOString(), place);
check("while off, an already-paid pickup can continue through the app's own server code", !(await pc.programmeState(db)).enabled && off.ok === true);
const begin = await db.rpc("pickup_begin", { _order_id: ORDER3, _merchandise_cents: 20000, _fee_cents: 400, _policy_version: "v1_2026", _accepted_at: new Date().toISOString() });
check("while off, no new protected pickup can be started", /switched off/.test(begin.error?.message ?? ""));
check("the Owner switches it back on", (await pc.ownerSetSettings(db, OWNER, { enabled: true }, "app rehearsal end")).ok && fin.settingsHistory.length >= 1);
if (failed) process.exit(1);
