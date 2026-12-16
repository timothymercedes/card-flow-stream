// Local Pickup checkout end to end: the app's real server code, the rehearsed database, and Stripe TEST MODE for real
// (tax worked out for the pickup address, a payment form paid with the 4242 test card in a browser, a refund and a tax reversal).
// Started only by checkout-e2e.sh. Never touches the shared database and can never take real money.
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PostgrestClient } from "@supabase/postgrest-js";
import { createStripeClient } from "../../src/lib/paymentClients.server";
import { calculateFees } from "../../src/lib/stripe.server";
import { tieredCommissionCents } from "../../src/lib/feePolicy";
import * as co from "../../src/lib/pickupCheckout.server";
import * as pc from "../../src/lib/pickupCenter.server";
import { pickupStep } from "../../src/lib/pickupCenter";

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })), body = b64(JSON.stringify({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 1800 }));
const jwt = `${head}.${body}.${createHmac("sha256", process.env["PICKUP_TEST_JWT_SECRET"]!).update(`${head}.${body}`).digest("base64url")}`;
const db: any = new PostgrestClient(process.env["PICKUP_TEST_URL"]!, { headers: { Authorization: `Bearer ${jwt}` } });
const stripe = createStripeClient("sandbox");
const PK = process.env["PICKUP_TEST_PK"]!;
const u = (k: number) => `00000000-0000-0000-0000-${String(k).padStart(12, "0")}`;
const OWNER = u(1), SELLER = u(8001), BUYER = u(8002), OTHER = u(8003), UNVERIFIED = u(8004), L1 = u(8101), L2 = u(8102), L3 = u(8103);
let failed = 0;
const check = (name: string, ok: unknown) => { if (ok) console.log(`PASS: checkout: ${name}`); else { failed++; console.log(`FAIL: checkout: ${name}`); } };
const must = async (q: PromiseLike<{ error: any; data?: any }>) => { const r = await q; if (r.error) throw new Error(`setup: ${r.error.message}`); return r as any; };
const pay = (secret: string) => execFileSync("python3", [new URL("./pay.py", import.meta.url).pathname, PK, secret], { encoding: "utf8", timeout: 150000 });
const row = async (id: string) => (await must(db.from("pickup_checkouts").select("*").eq("order_id", id).single())).data;
const sessionOf = async (id: string) => String((await row(id)).session_reference);
// The same two rules the app's checkout uses: weekly tiered commission (first sale of the week here) and the buyer-paid card-processing line.
const processingFor = (m: number, fee: number, taxCents: number, commissionCents: number) => calculateFees(m, { platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: commissionCents, extraChargeCents: fee + taxCents, feeSplitMode: "buyer" }).buyerProcessingFee;
const charges: co.PickupCharges = async (x) => { const commissionCents = tieredCommissionCents(0, x.merchandiseCents); const extra = x.protectionFeeCents + x.taxCents - x.creditCents;
  return { commissionCents, processingFeeCents: processingFor(x.merchandiseCents + Math.min(0, extra), Math.max(0, extra), 0, commissionCents) }; };
const start = (buyerId: string, listingId: string, policyAccepted = true, environment: co.PickupEnv = "sandbox", useCredit = false) =>
  co.startPickupCheckout(db, stripe, { buyerId, listingId, environment, policyAccepted, charges, useCredit, returnUrl: "http://127.0.0.1:55470/done.html?session_id={CHECKOUT_SESSION_ID}" });

await must(db.from("profiles").insert([SELLER, BUYER, OTHER].map((id) => ({ id, id_status: "approved" })).concat([{ id: UNVERIFIED, id_status: "none" }])));
await must(db.rpc("set_pickup_protection_settings", { _actor: OWNER, _patch: { enabled: true }, _reason: "checkout-flow setup" }));
await must(db.from("listings").insert([{ id: L1, seller_id: SELLER, title: "Graded card (pickup test)", price: 200 }, { id: L2, seller_id: SELLER, title: "Sealed box (pickup test)", price: 80 }, { id: L3, seller_id: SELLER, title: "Shipping-only item", price: 50 }]));
// A real street address in a state where the Test Mode tax registration is active (New York): Buffalo City Hall.
const placeId = (await must(db.rpc("pickup_place_save", { _seller: SELLER, _id: null, _label: "Shop", _address: "65 Niagara Square", _city: "Buffalo", _state: "NY", _postal_code: "14202", _country: "US", _lat: 42.8867, _lng: -78.8792, _area_label: "Downtown Buffalo, NY" }))).data as string;
for (const l of [L1, L2]) await must(db.rpc("pickup_listing_set", { _seller: SELLER, _listing_id: l, _mode: "pickup", _place_id: placeId }));

// Earlier parts of the rehearsal leave their own tax records in this database; this flow counts only what it adds.
const tax0 = (await co.pickupTaxSummary(db))?.["sandbox"] ?? { collectedCents: 0, refundedCents: 0, heldCents: 0, orders: 0 };
// ── Refusals before any price or payment form ──
check("a real-money pickup payment cannot start (Test Mode only)", (await start(BUYER, L1, true, "live")).ok === false);
check("the buyer must accept the pickup rules first", (await start(BUYER, L1, false)).ok === false);
check("a buyer without a verified ID is refused before payment", (await start(UNVERIFIED, L1)).ok === false);
check("a seller cannot buy their own item", (await start(SELLER, L1)).ok === false);
check("an item not offered for pickup is refused", (await start(BUYER, L3)).ok === false);
check("none of those refusals left an order or a hold behind", (await must(db.from("pickup_checkouts").select("order_id").in("buyer_id", [BUYER, OTHER, UNVERIFIED, SELLER]))).data.length === 0);

// ── The price the buyer sees, with real tax for the pickup address ──
const s1 = await start(BUYER, L1);
check("checkout opens with an itemized price", s1.ok);
if (!s1.ok) { console.log("FAIL: checkout: stopped: " + s1.error); process.exit(1); }
const b = s1.breakdown;
console.log(`INFO: checkout: item $${b.merchandiseCents / 100}, protection fee $${b.protectionFeeCents / 100}, sales tax $${b.taxCents / 100} (${b.taxJurisdiction}), total $${b.totalCents / 100}`);
check("the protection fee is 2% ($4.00 on $200.00) and shipping is $0", b.merchandiseCents === 20000 && b.protectionFeeCents === 400 && b.shippingCents === 0);
check("sales tax is Buffalo's 8.75% on the item ($17.50), answered by the tax service for the street address", b.taxCents === 1750 && /^US-NY/.test(b.taxJurisdiction ?? "") && /Erie|New York/i.test(b.taxJurisdiction ?? ""));
check("the card-processing line follows the existing Marketplace rule and is shown before payment", b.processingFeeCents > 0 && b.processingFeeCents === processingFor(20000, 400, 1750, 1000));
check("the total is item + fee + card processing + tax and nothing else", b.totalCents === b.merchandiseCents + b.protectionFeeCents + b.processingFeeCents + b.taxCents);
check("what the buyer receives carries no address", !/Niagara|14202/.test(JSON.stringify(s1)));
const sess1 = await stripe.checkout.sessions.retrieve(await sessionOf(s1.orderId), { expand: ["line_items"] });
check("the payment form is a Test Mode one for exactly that total, with the tax on its own line", sess1.livemode === false && sess1.amount_total === b.totalCents && (sess1.line_items?.data ?? []).some((l) => /^Sales tax/.test(l.description ?? "") && l.amount_total === 1750) && (sess1.line_items?.data ?? []).some((l) => l.description === "Card processing" && l.amount_total === b.processingFeeCents));
check("someone else is told the item is being paid for", (await start(OTHER, L1)).ok === false);
check("nothing is paid and no pickup exists before payment", (await row(s1.orderId)).status === "quoted" && (await pc.listPickups(db, BUYER)).pickups.length === 0);
check("settling before the buyer pays does nothing", (await co.settlePickupSession(db, stripe, sess1.id, "sandbox")).outcome === "pending");
let rc = await co.pickupReceipt(db, BUYER, s1.orderId);
check("the buyer can see the pending price; an outsider cannot", rc.ok && rc.receipt.status === "quoted" && rc.receipt.totalCents === b.totalCents && (await co.pickupReceipt(db, OTHER, s1.orderId)).ok === false);

// ── A real Test Mode payment through the payment form ──
console.log("INFO: checkout: " + pay(s1.clientSecret).trim());
const set1 = await co.settlePickupSession(db, stripe, sess1.id, "sandbox");
check("the payment is confirmed with the card processor and accepted", set1.outcome === "paid" && set1.taxRecorded);
check("confirming it again changes nothing", (await co.settlePickupSession(db, stripe, sess1.id, "sandbox")).outcome === "paid" && (await must(db.from("pickup_tax_ledger").select("id").eq("order_id", s1.orderId))).data.length === 1);
const paid1 = await row(s1.orderId);
const pi1 = await stripe.paymentIntents.retrieve(String(paid1.payment_reference));
check("the card processor received exactly the total shown", pi1.status === "succeeded" && pi1.amount_received === b.totalCents && pi1.livemode === false);
const tax = async () => { const t = (await co.pickupTaxSummary(db))?.["sandbox"]; return t ? { collectedCents: t.collectedCents - tax0.collectedCents, refundedCents: t.refundedCents - tax0.refundedCents, heldCents: t.heldCents - tax0.heldCents } : undefined; };
check("sales tax is held on its own record: $17.50 collected, $17.50 held", (await tax())?.collectedCents === 1750 && (await tax())?.heldCents === 1750);
const ord1 = (await must(db.from("orders").select("payment_status,amount,seller_payout_amount,commission_amount,listing_id,buyer_processing_fee_cents").eq("id", s1.orderId).single())).data;
check("the seller's earnings are the item price minus the 5% commission ($190.00): no tax, no buyer fee, no card processing", ord1.payment_status === "paid" && Number(ord1.amount) === 200 && Number(ord1.commission_amount) === 10 && Number(ord1.seller_payout_amount) === 190 && ord1.listing_id === L1 && Number(ord1.buyer_processing_fee_cents) === b.processingFeeCents);
try {
  const ch = await stripe.charges.retrieve(String(pi1.latest_charge), { expand: ["balance_transaction"] });
  const cost = (ch.balance_transaction as any)?.fee as number | undefined;
  if (typeof cost === "number") { console.log(`INFO: checkout: card processor charged $${cost / 100}; buyer's card-processing line $${b.processingFeeCents / 100}`); check("the card-processing line covers what the card processor charged, to the cent or within one", Math.abs(cost - b.processingFeeCents) <= 1); }
} catch (e) { console.log("INFO: checkout: card processor cost could not be read in Test Mode: " + (e as Error).message); }
const fund = (await must(db.from("verification_fund_ledger").select("kind,amount_cents").eq("order_id", s1.orderId))).data as any[];
check("the $4.00 protection fee went to the Verification Fund, not to the seller or the tax record", fund.length === 1 && fund[0].kind === "pickup_protection_fee" && Number(fund[0].amount_cents) === 400);
const tx = await stripe.tax.transactions.retrieve(String(paid1.tax_transaction_reference));
check("the sale is filed in the tax service's reports for that order", tx.type === "transaction" && tx.reference === `pickup-${s1.orderId}`);
rc = await co.pickupReceipt(db, BUYER, s1.orderId);
check("the buyer's receipt lists item, fee, tax and total", rc.ok && rc.receipt.status === "paid" && rc.receipt.merchandiseCents === 20000 && rc.receipt.protectionFeeCents === 400 && rc.receipt.taxCents === 1750 && rc.receipt.processingFeeCents === b.processingFeeCents && rc.receipt.totalCents === b.totalCents && !!rc.receipt.paidAt);
const src = await co.pickupReceipt(db, SELLER, s1.orderId);
check("the seller's copy shows the item price, the commission and their earnings, never the buyer's lines", src.ok && src.receipt.merchandiseCents === 20000 && src.receipt.commissionCents === 1000 && src.receipt.sellerPayoutCents === 19000 && src.receipt.taxCents === undefined && src.receipt.protectionFeeCents === undefined && src.receipt.processingFeeCents === undefined);
check("the item cannot be sold a second time", (await start(OTHER, L1)).ok === false);
check("a paid pickup cannot be cancelled from checkout", (await co.cancelPickupCheckout(db, stripe, BUYER, s1.orderId)).ok === false);

// ── Every protection still applies after payment ──
let mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === s1.orderId);
check("the paid pickup appears in the Local Pickup Center with scheduling as the next step", mine.length === 1 && pickupStep(mine[0]!) === "schedule" && mine[0]!.protectionFeeCents === 400);
check("the address is still hidden right after payment", (await pc.meetingAddress(db, BUYER, s1.orderId) as any).available !== true);
check("Accept Item and the handover code are still refused before meeting", (await pc.acceptItem(db, BUYER, s1.orderId)).ok === false);
check("the seller proposes and the buyer accepts a time at the fixed place", (await pc.proposeAppointment(db, SELLER, s1.orderId, new Date(Date.now() + 2 * 864e5).toISOString(), { latitude: 42.8867, longitude: -78.8792, address: "65 Niagara Square" })).ok);
mine = (await pc.listPickups(db, BUYER)).pickups.filter((p) => p.orderId === s1.orderId);
check("the buyer confirms it; the live check is next and the address stays hidden", (await pc.answerAppointment(db, BUYER, mine[0]!.proposal!.id, true, null)).ok && (await pc.meetingAddress(db, BUYER, s1.orderId) as any).reason === "liveness_required");

// ── Refund after a staff-confirmed buyer no-show: real refund, real tax reversal ──
const bad = await co.refundPickup(db, stripe, { orderId: s1.orderId, merchandiseCents: 20001, feeCents: 0, tax: "none", reason: "too much", key: "bad" });
check("a refund larger than the item price is refused", bad.ok === false);
check("and that refusal sent nothing to the card processor", (await stripe.refunds.list({ payment_intent: pi1.id })).data.length === 0);
const rf = await co.refundPickup(db, stripe, { orderId: s1.orderId, merchandiseCents: 19400, feeCents: 0, tax: "all", reason: "Confirmed buyer no-show: $10.00 penalty kept ($4.00 fee counted toward it), tax returned in full", key: "noshow" });
check("the no-show refund goes out: $194.00 of the item plus all $17.50 of tax", rf.ok && rf.refundedCents === 21150);
const refunds = await stripe.refunds.list({ payment_intent: pi1.id });
check("the card processor confirms that refund", refunds.data.length === 1 && refunds.data[0]!.status === "succeeded" && refunds.data[0]!.amount === 21150);
check("returned tax leaves the tax record only: $17.50 collected, $17.50 returned, $0 held", (await tax())?.refundedCents === 1750 && (await tax())?.heldCents === 0);
const after = await row(s1.orderId);
check("the tax service's report shows the sale reversed", !!(await must(db.from("pickup_checkout_refunds").select("tax_reversal_reference").eq("order_id", s1.orderId).single())).data.tax_reversal_reference);
check("no part can be refunded twice", (await co.refundPickup(db, stripe, { orderId: s1.orderId, merchandiseCents: 700, feeCents: 0, tax: "none", reason: "again", key: "again" })).ok === false && Number(after.refunded_merchandise_cents) === 19400);
rc = await co.pickupReceipt(db, BUYER, s1.orderId);
check("the receipt shows the refund", rc.ok && rc.receipt.refundedTotalCents === 21150 && rc.receipt.refunds?.length === 1);

// ── Cancelling before payment, then a late payment on the old form is sent straight back ──
const s2 = await start(BUYER, L2);
check("a second item opens its own checkout ($80.00 + $1.60 fee + $7.00 tax + card processing)", s2.ok && s2.breakdown.processingFeeCents > 0 && s2.breakdown.totalCents === 8000 + 160 + 700 + s2.breakdown.processingFeeCents);
if (s2.ok) {
  await must(db.from("pickup_checkouts").update({ status: "cancelled", closed_reason: "test: closed while the form stayed open" }).eq("order_id", s2.orderId));
  const sid = (await must(db.from("pickup_checkouts").select("session_reference").eq("order_id", s2.orderId).single())).data.session_reference;
  console.log("INFO: checkout: " + pay(s2.clientSecret).trim());
  const late = await co.settlePickupSession(db, stripe, sid, "sandbox");
  check("a payment that arrives after the checkout closed is not accepted", late.outcome === "returned");
  const s = await stripe.checkout.sessions.retrieve(sid);
  const back = await stripe.refunds.list({ payment_intent: String(s.payment_intent) });
  check("that payment was sent back in full by the card processor", back.data.length === 1 && back.data[0]!.amount === s2.breakdown.totalCents && back.data[0]!.status === "succeeded");
  check("it left no order paid, no pickup, no tax and no fee on the books", (await row(s2.orderId)).status === "returned" && (await must(db.from("orders").select("payment_status").eq("id", s2.orderId).single())).data.payment_status !== "paid"
    && (await must(db.from("pickup_tax_ledger").select("id").eq("order_id", s2.orderId))).data.length === 0 && (await must(db.from("verification_fund_ledger").select("id").eq("order_id", s2.orderId))).data.length === 0);
  check("replaying the late payment does not refund twice", (await co.settlePickupSession(db, stripe, sid, "sandbox")).outcome === "returned" && (await stripe.refunds.list({ payment_intent: String(s.payment_intent) })).data.length === 1);
  const s3 = await start(OTHER, L2);
  check("the item is free again for another buyer", s3.ok);
  if (s3.ok) {
    const sid3 = await sessionOf(s3.orderId);
    check("that buyer cancels before paying: the payment form is closed and nothing was charged", (await co.cancelPickupCheckout(db, stripe, OTHER, s3.orderId)).ok && (await stripe.checkout.sessions.retrieve(sid3)).status === "expired" && (await row(s3.orderId)).status === "cancelled");
  }
}
// ── Paying partly with Compensation Wallet credit ──
// Credit only ever comes from a collected penalty, so the rehearsal makes it the same way ($31.25 collected, 80% to the member).
const pen = (await must(db.from("pickup_penalties").insert({ order_id: u(8190), responsible: "seller", responsible_id: SELLER, affected_id: OTHER, merchandise_cents: 62500, penalty_cents: 3125, refund_merchandise_cents: 62500, compensation_bps: 8000 }).select("id").single())).data.id;
await must(db.rpc("pickup_penalty_collect", { _penalty: pen, _cents: 3125, _key: "rehearsal:flow" }));
const wallet = async () => (await pc.readWallet(db, OTHER)).availableCents;
const w0 = await wallet();
const s4 = await start(OTHER, L2, true, "sandbox", true);
check("a buyer with wallet credit sees it taken off what the card pays, with tax and the protection fee unchanged", s4.ok && s4.breakdown.creditCents === 2500 && s4.breakdown.taxCents === 700 && s4.breakdown.protectionFeeCents === 160
  && s4.breakdown.totalCents === 8000 + 160 + 700 + s4.breakdown.processingFeeCents - 2500);
if (s4.ok) {
  check("the card-processing line is smaller because the card pays less", s4.breakdown.processingFeeCents < processingFor(8000, 160, 700, 0) && s4.breakdown.processingFeeCents > 0);
  check("the credit is held at once and cannot be spent twice", (await wallet()) === w0 - 2500);
  const sid4 = await sessionOf(s4.orderId);
  check("the payment form asks the card for exactly the remaining amount", (await stripe.checkout.sessions.retrieve(sid4)).amount_total === s4.breakdown.totalCents);
  console.log("INFO: checkout: " + pay(s4.clientSecret).trim());
  check("the card payment is accepted and the credit is spent", (await co.settlePickupSession(db, stripe, sid4, "sandbox")).outcome === "paid" && (await wallet()) === w0 - 2500);
  const r4 = await row(s4.orderId);
  check("the seller's commission and earnings are worked out on the item price, untouched by the credit or the protection fee", Number(r4.commission_cents) + Number(r4.seller_payout_cents) === 8000 && Number(r4.protection_fee_cents) === 160 && Number(r4.credit_applied_cents) === 2500);
  const part = await co.refundPickup(db, stripe, { orderId: s4.orderId, merchandiseCents: 3000, feeCents: 0, tax: "none", reason: "Part refund agreed by staff", key: "11111111-1111-4111-8111-111111111111" });
  check("a part refund goes to the card first", part.ok && part.cardCents === 3000 && part.walletCents === 0);
  const rest = await co.refundPickup(db, stripe, { orderId: s4.orderId, merchandiseCents: 5000, feeCents: 160, processingCents: s4.breakdown.processingFeeCents, tax: "all", reason: "Rest of the refund agreed by staff", key: "22222222-2222-4222-8222-222222222222" });
  check("the rest returns the remaining card money to the card and the credit to the wallet, never as cash", rest.ok && rest.cardCents === s4.breakdown.totalCents - 3000 && rest.walletCents === 2500 && (await wallet()) === w0);
  const sent = await stripe.refunds.list({ payment_intent: String(r4.payment_reference) });
  check("the card processor sent back exactly what the card paid", sent.data.reduce((n, x) => n + x.amount, 0) === s4.breakdown.totalCents);
  const over = await co.refundPickup(db, stripe, { orderId: s4.orderId, merchandiseCents: 1, feeCents: 0, tax: "none", reason: "One cent more than was paid", key: "33333333-3333-4333-8333-333333333333" });
  check("nothing more can be refunded", over.ok === false);
}
await must(db.rpc("set_pickup_protection_settings", { _actor: OWNER, _patch: { enabled: false }, _reason: "checkout-flow off" }));
check("with Local Pickup switched off no checkout can start", (await start(OTHER, L2)).ok === false);
console.log(failed ? `FAIL: checkout: ${failed} failed` : "PASS: checkout: every step above ran against Stripe Test Mode with no real money");
