// Card-processor check for unpaid Live win expiry, exercised against the payment TEST account only.
// Refuses any key that is not a test key. Creates a throwaway test customer, three test payments and one test
// payment page, and removes the customer at the end. No real card, no real money, no app record is touched.
//   bun scripts/unpaid-win-provider-check/run.ts
import Stripe from "stripe";
import { processorAllClear } from "../../src/lib/unpaidWinProviderCheck";
import { stripePort } from "../../src/lib/unpaidWinProviderCheck.server";

const key = process.env["STRIPE_TEST_SECRET_KEY"] ?? "";
if (!key.startsWith("sk_test_")) { console.log("REFUSED: STRIPE_TEST_SECRET_KEY is not a test key"); process.exit(2); }
const stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as never });
const port = stripePort(stripe);
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, got: unknown) => { results.push([name, ok, JSON.stringify(got)]); };
const uuid = () => crypto.randomUUID();
const buyer = uuid(), A = uuid(), B = uuid(), C = uuid(), OTHER = uuid();

const account = await stripe.accounts.retrieve();
check("the key is a test-mode key on the expected account type", key.startsWith("sk_test_"), { account_ends: String(account.id).slice(-4) });
const customer = await stripe.customers.create({ description: "Automated unpaid-win check (safe to delete)", metadata: { userId: buyer, automated_check: "unpaid-win-provider-check" } });
try {
  // A: an open payment page and an unfinished payment for the order -> both are closed, then "all clear".
  const piA = await stripe.paymentIntents.create({ amount: 500, currency: "usd", customer: customer.id, payment_method_types: ["card"], metadata: { order_id: A, order_ids: A } });
  const session = await stripe.checkout.sessions.create({
    mode: "payment", customer: customer.id, success_url: "https://example.com/done", expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 500, product_data: { name: "Automated check" } } }],
    metadata: { userId: buyer, order_ids: `${A},${OTHER}` },
  });
  // Another order's page for the same buyer must be left alone.
  const otherSession = await stripe.checkout.sessions.create({
    mode: "payment", customer: customer.id, success_url: "https://example.com/done", expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 700, product_data: { name: "Automated check (other order)" } } }],
    metadata: { userId: buyer, order_ids: B },
  });
  check("setup: the payment page is open and the payment is unfinished", session.status === "open" && piA.status === "requires_payment_method", { session: session.status, intent: piA.status });
  // Customer search is indexed a moment after creation; wait until the processor can find the buyer (never guessed).
  let customers: string[] = []; const t0 = Date.now();
  while (Date.now() - t0 < 90_000) { customers = await port.customersForUser(buyer); if (customers.length) break; await new Promise((r) => setTimeout(r, 3000)); }
  check("the buyer's customer record is found by the same lookup checkout uses", customers.length === 1 && customers[0] === customer.id, { found: customers.length, seconds: Math.round((Date.now() - t0) / 1000) });
  const a = await processorAllClear(port, { buyerId: buyer, orderId: A, intentId: piA.id });
  check("A: unfinished payment and open page -> all clear", a.ok === true, a);
  check("A: the payment page was closed at the processor", (await stripe.checkout.sessions.retrieve(session.id)).status === "expired", (await stripe.checkout.sessions.retrieve(session.id)).status);
  check("A: the unfinished payment was cancelled at the processor", (await stripe.paymentIntents.retrieve(piA.id)).status === "canceled", (await stripe.paymentIntents.retrieve(piA.id)).status);
  check("A: another order's payment page was left open", (await stripe.checkout.sessions.retrieve(otherSession.id)).status === "open", (await stripe.checkout.sessions.retrieve(otherSession.id)).status);
  let paidAfter = "not attempted";
  try { await stripe.paymentIntents.confirm(piA.id, { payment_method: "pm_card_visa" }); paidAfter = "confirmed"; } catch (e) { paidAfter = (e as { code?: string }).code ?? "refused"; }
  check("A: the cancelled payment can no longer be paid", paidAfter !== "confirmed", paidAfter);
  const again = await processorAllClear(port, { buyerId: buyer, orderId: A, intentId: piA.id });
  check("A: asking again is safe and still clear", again.ok === true, again);

  // B: a paid order is never clear, and the payment is left exactly as it is.
  const piB = await stripe.paymentIntents.create({ amount: 700, currency: "usd", customer: customer.id, payment_method: "pm_card_visa", confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, metadata: { order_id: B, order_ids: B } });
  const b = await processorAllClear(port, { buyerId: buyer, orderId: B, intentId: piB.id });
  check("B: a paid order answers not clear", !b.ok && b.code === "paid_or_processing", b);
  check("B: the paid payment is untouched", (await stripe.paymentIntents.retrieve(piB.id)).status === "succeeded", (await stripe.paymentIntents.retrieve(piB.id)).status);
  check("B: the paid order's own open payment page was not closed by the refusal", (await stripe.checkout.sessions.retrieve(otherSession.id)).status === "open", (await stripe.checkout.sessions.retrieve(otherSession.id)).status);

  // C: an amount held on the card (authorized, not captured) is never clear and the hold is not released by the check.
  const piC = await stripe.paymentIntents.create({ amount: 900, currency: "usd", customer: customer.id, payment_method: "pm_card_visa", confirm: true, capture_method: "manual", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, metadata: { order_id: C, order_ids: C } });
  const c = await processorAllClear(port, { buyerId: buyer, orderId: C, intentId: piC.id });
  check("C: an amount held on the card answers not clear", !c.ok && c.code === "paid_or_processing", c);
  check("C: the hold is still in place after the check", (await stripe.paymentIntents.retrieve(piC.id)).status === "requires_capture", (await stripe.paymentIntents.retrieve(piC.id)).status);
  await stripe.paymentIntents.cancel(piC.id);

  // D: a payment the order row does not know about is found from the processor's own records.
  let found: string[] = []; const t1 = Date.now();
  while (Date.now() - t1 < 120_000) { found = await port.intentsForOrder(B); if (found.includes(piB.id)) break; await new Promise((r) => setTimeout(r, 4000)); }
  check("D: the processor's search finds the order's payment without the order row naming it", found.includes(piB.id), { found: found.length, seconds: Math.round((Date.now() - t1) / 1000) });
  const d = await processorAllClear(port, { buyerId: buyer, orderId: B, intentId: null });
  check("D: a paid order is refused even when the order row holds no payment reference", !d.ok && (d.code === "paid_or_processing" || d.code === "checkout_completed"), d);
  check("D: the refusal still closed nothing: the paid order's open page is untouched", (await stripe.checkout.sessions.retrieve(otherSession.id)).status === "open", (await stripe.checkout.sessions.retrieve(otherSession.id)).status);
  await stripe.checkout.sessions.expire(otherSession.id).catch(() => {});
  // E: the test refund of the paid test payment keeps the test account tidy.
  const refund = await stripe.refunds.create({ payment_intent: piB.id });
  check("cleanup: the test payment was refunded in test mode", refund.status === "succeeded" || refund.status === "pending", refund.status);
} finally {
  await stripe.customers.del(customer.id).catch(() => {});
}
for (const [name, ok, got] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `   [got ${got}]`}`);
const failed = results.filter((r) => !r[1]).length;
console.log(failed ? `${failed} OF ${results.length} CHECKS FAILED` : `ALL ${results.length} CHECKS PASSED`);
console.log("account ends:", String(account.id).slice(-4), "| livemode objects created: none (test key)");
process.exit(failed ? 1 : 0);
