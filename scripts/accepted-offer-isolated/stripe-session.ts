// Isolated payment check for an accepted offer. Stripe TEST MODE only; the app's database is never contacted.
// Builds the charge for a $2.00 accepted offer on a $94.33 listing with the app's own rules, opens a real test
// payment page with the app's own line builder, and (after the page is paid) verifies the charge and the receipt.
//   bun scripts/accepted-offer-isolated/stripe-session.ts create   -> writes /tmp/offer-pay/session.json
//   bun scripts/accepted-offer-isolated/stripe-session.ts verify   -> reads it back from Stripe and checks everything
import { writeFileSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createStripeClient } from "@/lib/paymentClients.server";
import { calculateFees } from "@/lib/stripe.server";
import { calculateOrderTaxCents } from "@/lib/salesTax";
import { classifyShipItem, quoteShipping } from "@/lib/shippingRules";
import { marketplaceBuyerPlatformFeeCents } from "@/lib/feePolicy";
import { acceptedOfferCartInfo, offerOrderAmounts, offerOrderWithinOffer, orderItemCents } from "@/lib/acceptedOfferOrder";
import { chargeTotalCents, itemizedCharge, stripeLineItems } from "@/lib/checkoutBreakdown";
import { receiptBreakdown } from "@/lib/orderReceipt";
import { closeOpenCheckouts, type ReleaseStripe } from "@/lib/acceptedOfferRelease.server";

const FILE = "/tmp/offer-pay/session.json";
const LISTING = { title: "Dark Dugtrio", category: "Pokémon", department: "collectibles", price: 94.33, buy_now_price: 94.33 };
const OFFER_USD = 2.0, STATE = "NY";
const results: Array<[boolean, string]> = [];
const check = (ok: boolean, name: string) => { results.push([ok, name]); console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

function charge() {
  const kind = classifyShipItem(LISTING);
  const shippingCents = quoteShipping([{ kind, quantity: 1, valueCents: Math.round(OFFER_USD * 100), mode: "carrier", flatCents: 0, cardShip: "standard" }]).buyerCents;
  const order = offerOrderAmounts(OFFER_USD, shippingCents / 100);
  const itemsCents = orderItemCents(order);
  const taxCents = calculateOrderTaxCents(itemsCents, shippingCents, "US", STATE);
  const platformFeeCents = marketplaceBuyerPlatformFeeCents(itemsCents);
  const fees = calculateFees(itemsCents, { commissionCentsOverride: Math.round(itemsCents * 0.05), platformFeeCentsOverride: platformFeeCents, sellerAbsorbedFeeCentsOverride: 0, extraChargeCents: shippingCents + taxCents });
  const total = fees.buyerTotal + shippingCents + taxCents;
  const lines = itemizedCharge({ itemsCents, shippingCents, taxCents, insuranceCents: 0, platformFeeCents: fees.platformFee, intlFeeCents: fees.intlFee, processingFeeCents: fees.buyerProcessingFee }, total);
  return { order, itemsCents, shippingCents, taxCents, platformFeeCents: fees.platformFee, processingCents: fees.buyerProcessingFee, total, lines };
}

const stripe = createStripeClient("sandbox");
const mode = process.argv[2];

if (mode === "create") {
  const c = charge();
  const info = acceptedOfferCartInfo(OFFER_USD, LISTING);
  check(c.itemsCents === 200, `item line is the accepted offer ${usd(c.itemsCents)}, not the listing price ${usd(info.listPriceCents ?? 0)}`);
  check(offerOrderWithinOffer(c.order, OFFER_USD) && !offerOrderWithinOffer({ amount: 94.33 + 0.8, shipping_amount: 0.8 }, OFFER_USD), "an order at the listing price would be refused before payment");
  check(c.shippingCents === 80, `shipping is charged once at the card rate: ${usd(c.shippingCents)}`);
  check(c.platformFeeCents === 0 && !c.lines.some((l) => l.key === "platform_fee"), "no platform fee line");
  check(chargeTotalCents(c.lines) === c.total, `lines add up to the charge ${usd(c.total)}`);
  const buyerId = randomUUID(), orderId = randomUUID();
  const customer = await stripe.customers.create({ name: "Isolated accepted-offer test", metadata: { userId: buyerId, isolated_test: "accepted-offer" } });
  const make = (tag: string) => stripe.checkout.sessions.create({
    ui_mode: "embedded_page", mode: "payment", customer: customer.id,
    return_url: "http://localhost:8799/done.html?session_id={CHECKOUT_SESSION_ID}",
    line_items: stripeLineItems(c.lines, LISTING.title),
    // No order, buyer or seller of the real site is named on the payment, so no real record can be matched to it.
    payment_intent_data: { description: LISTING.title, metadata: { isolated_test: "accepted-offer", subtotal_cents: String(c.itemsCents), shipping_cents: String(c.shippingCents), tax_cents: String(c.taxCents) } },
    metadata: { isolated_test: "accepted-offer", verification_only: "true", order_ids: orderId, tag },
  } as any);
  const pay = await make("pay"), abandon = await make("abandon");
  const items = await stripe.checkout.sessions.listLineItems(pay.id, { limit: 20 });
  const got = items.data.map((i) => [i.description, i.amount_total] as const);
  console.log("Stripe line items:", JSON.stringify(got));
  check(JSON.stringify(got) === JSON.stringify(c.lines.map((l) => [l.key === "items" ? LISTING.title : l.label, l.cents])), "Stripe's payment page lists exactly the app's lines");
  check(pay.amount_total === c.total, `Stripe will charge ${usd(pay.amount_total ?? 0)}, the app's total`);
  check(!got.some(([, cents]) => cents === 9433 || cents === 1125 || cents === 925), "the listing price ($94.33), the old $11.25 and the old $9.25 shipping appear nowhere");
  writeFileSync(FILE, JSON.stringify({ charge: c, buyerId, orderId, customerId: customer.id, payId: pay.id, abandonId: abandon.id, clientSecret: pay.client_secret }));
} else if (mode === "verify") {
  const saved = JSON.parse(readFileSync(FILE, "utf8"));
  const c = saved.charge as ReturnType<typeof charge>;
  const s: any = await stripe.checkout.sessions.retrieve(saved.payId, { expand: ["payment_intent.latest_charge"] });
  const pi = s.payment_intent, ch = pi?.latest_charge;
  check(s.status === "complete" && s.payment_status === "paid", "test payment completed");
  check(s.amount_total === c.total && pi?.amount === c.total && pi?.amount_received === c.total, `payment confirmation: ${usd(pi?.amount_received ?? 0)} received = the itemized total`);
  check(ch?.amount === c.total && ch?.paid === true && ch?.livemode === false, "charge is test mode, paid, for the same amount");
  check(typeof ch?.receipt_url === "string" && ch.receipt_url.startsWith("https://"), "Stripe issued a receipt for the charge");
  console.log("Stripe receipt (test):", ch?.receipt_url);
  // The order record the payment confirmation would write, and the receipt the app builds from it.
  const record = { amount: c.order.amount, shipping_amount: c.order.shipping_amount, tax_cents: c.taxCents, platform_fee_cents: c.platformFeeCents, buyer_processing_fee_cents: c.processingCents, final_charged_total_cents: c.itemsCents + c.platformFeeCents + c.shippingCents + c.taxCents + c.processingCents };
  const receipt = receiptBreakdown(record);
  console.log("App receipt lines:", receipt.parts.map((p) => `${p.label} ${usd(p.cents)}`).join(" | "), "| Total", usd(receipt.totalCents));
  check(record.final_charged_total_cents === ch?.amount, "order record total = amount Stripe charged");
  check(receipt.totalCents === ch?.amount && receipt.parts.reduce((a, p) => a + p.cents, 0) === ch?.amount, "app receipt total and its lines = amount Stripe charged");
  check(receipt.parts[0]?.label === "Item" && receipt.parts[0]?.cents === 200, "receipt item is the $2.00 offer");
  // Cancel / timed release against the real test payment provider (its customer search can lag a minute behind).
  let paid: Awaited<ReturnType<typeof closeOpenCheckouts>> | null = null;
  for (let i = 0; i < 20; i++) {
    const found = await stripe.customers.search({ query: `metadata['userId']:'${saved.buyerId}'`, limit: 5 });
    if (found.data.length) break;
    await new Promise((r) => setTimeout(r, 6000));
  }
  paid = await closeOpenCheckouts(stripe as unknown as ReleaseStripe, saved.buyerId, [saved.orderId], [], Date.now());
  check(paid.ok === false && paid.code === "already_paid", "a paid checkout blocks cancel and timed release");
  const before: any = await stripe.checkout.sessions.retrieve(saved.abandonId);
  check(before.status === "open", "the abandoned payment page was still open and payable");
  // With the paid page out of the picture, the open one is closed so it can never be paid later.
  const onlyOpen = { ...stripe, checkout: { sessions: { ...stripe.checkout.sessions, list: async (p: any) => ({ data: (await stripe.checkout.sessions.list(p)).data.filter((x) => x.id === saved.abandonId) }), expire: (id: string) => stripe.checkout.sessions.expire(id), retrieve: (id: string) => stripe.checkout.sessions.retrieve(id) } }, customers: stripe.customers, paymentIntents: stripe.paymentIntents } as unknown as ReleaseStripe;
  const closed = await closeOpenCheckouts(onlyOpen, saved.buyerId, [saved.orderId], [], Date.now());
  const after: any = await stripe.checkout.sessions.retrieve(saved.abandonId);
  check(closed.ok === true && closed.closed === 1 && after.status === "expired", "an open payment page is closed at Stripe before the listing is released");
} else { console.error("use: create | verify"); process.exit(2); }
const failed = results.filter(([ok]) => !ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
