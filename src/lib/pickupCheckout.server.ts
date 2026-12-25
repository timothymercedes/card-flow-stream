// Local Pickup checkout: one itemized price before payment, sales tax from the tax service for the seller's exact pickup
// place (kept apart from earnings and revenue), server-verified payment, refunds and receipts.
// Real payments run only on the published site once the Owner opened them (pickupRelease.server.ts); test payments
// only on the separate test backend. The database enforces both again. A real payment is charged like a Marketplace
// sale: the seller's earnings go to the seller's own payment account with the payment (Owner decision, Dec 25 2026).
// The buyer never receives the pickup address from here, only amounts.
import type Stripe from "stripe";
import { fixPickupPlaceAndTax } from "./pickupSelling.server";
import type { PickupTaxApi } from "./pickupTax.server";
import { splitPickupRefund } from "./pickupMoney";
import { pickupLiveCreditCap, pickupPlatformShare, pickupSellerTakeBack } from "./pickupRelease";
import { pickupSettleOpen, pickupStartOpen } from "./pickupRelease.server";

type Db = any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42501"]);
export const PICKUP_POLICY_VERSION = "v1_2026";
/** Stripe's general code for physical goods, until the accountant confirms a code per department. */
const GOODS_TAX_CODE = "txcd_99999999";
export type PickupEnv = "sandbox" | "live";
/** totalCents is what the card pays; creditCents is Compensation Wallet credit used toward the same price. */
export type PickupBreakdown = { merchandiseCents: number; protectionFeeCents: number; processingFeeCents: number; taxCents: number; shippingCents: 0; creditCents: number; totalCents: number; taxJurisdiction: string | null };
/** The seller's commission and the buyer's card-processing line for one pickup, worked out by the existing Marketplace rules. */
export type PickupCharges = (c: { orderId: string; sellerId: string; merchandiseCents: number; protectionFeeCents: number; taxCents: number; creditCents: number }) => Promise<{ commissionCents: number; processingFeeCents: number }>;
export type PickupStart = { ok: true; orderId: string; clientSecret: string; breakdown: PickupBreakdown } | { ok: false; unavailable: boolean; error: string };
export type PickupReceipt = {
  orderId: string; title: string; status: "open" | "quoted" | "paid" | "cancelled" | "expired" | "returned"; role: "buyer" | "seller"; test: boolean;
  merchandiseCents: number; paidAt: string | null; createdAt: string; refundedMerchandiseCents: number;
  protectionFeeCents?: number; taxCents?: number | null; totalCents?: number | null; taxJurisdiction?: string | null;
  processingFeeCents?: number; refundedProcessingCents?: number; commissionCents?: number; sellerPayoutCents?: number;
  creditAppliedCents?: number; restoredCreditCents?: number;
  refundedFeeCents?: number; refundedTaxCents?: number; refundedTotalCents?: number; closedReason?: string | null;
  refunds?: { at: string; cents: number; reason: string }[];
};

function refuse(error: { code?: string; message?: string }): { ok: false; unavailable: boolean; error: string } {
  if (MISSING.has(error.code ?? "") || /switched off|not released/i.test(error.message ?? "")) return { ok: false, unavailable: true, error: "Local Pickup checkout isn't open yet." };
  if (error.code === "P0001" && error.message) { const m = error.message.trim(); return { ok: false, unavailable: false, error: m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith(".") ? "" : ".") }; }
  console.error("[pickup-checkout]", error.code, error.message);
  return { ok: false, unavailable: false, error: "That didn't go through. Please try again. No payment was taken." };
}
const cents = (v: unknown) => Math.round(Number(v ?? 0));

/**
 * Holds the item, fixes the meeting place with its sales tax, and opens the payment form for exactly that total.
 * `sellerPayoutCents` is what the existing earnings rules give the seller for this price; it never includes tax or the buyer's fee.
 */
export async function startPickupCheckout(db: Db, stripe: Stripe, p: {
  buyerId: string; listingId: string; environment: PickupEnv; policyAccepted: boolean; returnUrl: string; customerId?: string;
  sellerPayoutCents?: (merchandiseCents: number) => number;
  /** Commission and card processing; without it both are zero (used only by rehearsals that test other parts). */
  charges?: PickupCharges;
  /** Use the buyer's Compensation Wallet credit toward this purchase (as much as is available and allowed). */
  useCredit?: boolean;
}): Promise<PickupStart> {
  if (!(await pickupStartOpen(db, p.environment))) return { ok: false, unavailable: true, error: "Local Pickup checkout isn't open yet." };
  if (!p.policyAccepted) return { ok: false, unavailable: false, error: "Please accept the Local Pickup rules to continue." };
  const listing = await db.from("listings").select("id,title,price,seller_id").eq("id", p.listingId).maybeSingle();
  if (listing.error) return refuse(listing.error);
  const merchandiseCents = Math.round(Number(listing.data?.price ?? 0) * 100);
  if (!listing.data || !Number.isInteger(merchandiseCents) || merchandiseCents <= 0) return { ok: false, unavailable: false, error: "This item isn't available for local pickup." };
  const title = String(listing.data.title ?? "Local Pickup item");
  // A real payment sends the seller's earnings to the seller's own payment account, so that account must exist, take
  // payments and belong to this seller, and the seller must pass the same sales and payout safeguards as on Marketplace.
  let sellerAccount: string | null = null;
  if (p.environment === "live") {
    try {
      const acct = await db.from("stripe_accounts").select("stripe_account_id, charges_enabled").eq("seller_id", listing.data.seller_id).maybeSingle();
      if (acct.error || !acct.data?.charges_enabled || !acct.data.stripe_account_id) return { ok: false, unavailable: false, error: "This seller can't take Local Pickup payments yet. No payment was taken." };
      sellerAccount = String(acct.data.stripe_account_id);
      const [{ assertSellerSalesOpenHere }, { assertSellerPayoutControlled }, { verifyConnectOwner }] = await Promise.all([import("./sellerSalesGate.server"), import("./payoutControl.server"), import("./stripeOwnership")]);
      assertSellerSalesOpenHere();
      await assertSellerPayoutControlled(String(listing.data.seller_id));
      await verifyConnectOwner(stripe, sellerAccount, String(listing.data.seller_id));
    } catch (e) {
      console.error("[pickup-checkout] seller not ready", (e as Error).message);
      return { ok: false, unavailable: false, error: "This seller can't take Local Pickup payments right now. No payment was taken." };
    }
  }
  const open = await db.rpc("pickup_checkout_open", {
    _buyer: p.buyerId, _listing: p.listingId, _merchandise_cents: merchandiseCents, _seller_payout_cents: (p.sellerPayoutCents ?? ((m) => m))(merchandiseCents),
    _environment: p.environment, _policy_version: PICKUP_POLICY_VERSION, _accepted_at: new Date().toISOString(),
  });
  if (open.error) return refuse(open.error);
  const orderId = String((open.data as any).order_id);
  const previous = (open.data as any).previous_session as string | null;
  if (previous) { try { await stripe.checkout.sessions.expire(previous); } catch { /* it expires by itself; a payment on it is sent back */ } }
  const abandon = async () => { await db.rpc("pickup_checkout_cancel", { _order_id: orderId, _buyer: p.buyerId }); };

  const tax = await fixPickupPlaceAndTax(db, stripe.tax as unknown as PickupTaxApi, { orderId, listingId: p.listingId, merchandiseCents, environment: p.environment, taxCode: GOODS_TAX_CODE });
  if (!tax.ok) { await abandon(); return { ok: false, unavailable: tax.reason === "unavailable", error: tax.buyerMessage }; }
  // Wallet credit is held before the charges so the card-processing line is worked out on what the card really pays.
  let creditCents = 0;
  if (p.useCredit) {
    // On a real pickup the card must still cover the seller's earnings, so credit covers the buyer's fee and tax only.
    let want = 100_000_000;
    if (p.environment === "live") {
      const fee = await db.from("pickup_checkouts").select("protection_fee_cents").eq("order_id", orderId).single();
      if (fee.error) { await abandon(); return refuse(fee.error); }
      want = pickupLiveCreditCap(cents(fee.data.protection_fee_cents), tax.taxCents);
    }
    const held = want > 0 ? await db.rpc("pickup_checkout_use_credit", { _order_id: orderId, _buyer: p.buyerId, _want_cents: want }) : { data: 0, error: null };
    if (held.error) { await abandon(); return refuse(held.error); }
    creditCents = cents(held.data);
  }
  if (p.charges) {
    // Fixed before the price is shown: the seller's commission and the buyer's card-processing line. A failure ends the checkout; nothing was charged.
    try {
      const fee = await db.from("pickup_checkouts").select("protection_fee_cents").eq("order_id", orderId).single();
      if (fee.error) throw new Error(fee.error.message);
      const ch = await p.charges({ orderId, sellerId: String(listing.data.seller_id), merchandiseCents, protectionFeeCents: cents(fee.data.protection_fee_cents), taxCents: tax.taxCents, creditCents });
      const set = await db.rpc("pickup_checkout_set_charges", { _order_id: orderId, _commission_cents: Math.round(ch.commissionCents), _processing_fee_cents: Math.round(ch.processingFeeCents) });
      if (set.error) throw new Error(set.error.message);
    } catch (e) {
      console.error("[pickup-checkout] charges", (e as Error).message);
      await abandon();
      return { ok: false, unavailable: false, error: "The price couldn't be worked out. No payment was taken. Please try again." };
    }
  }
  const priced = await db.rpc("pickup_checkout_price", { _order_id: orderId, _buyer: p.buyerId });
  if (priced.error) { await abandon(); return refuse(priced.error); }
  const q = priced.data as any;
  const breakdown: PickupBreakdown = { merchandiseCents: cents(q.merchandise_cents), protectionFeeCents: cents(q.protection_fee_cents), processingFeeCents: cents(q.processing_fee_cents), taxCents: cents(q.tax_cents), shippingCents: 0, creditCents: cents(q.credit_cents), totalCents: cents(q.total_cents), taxJurisdiction: q.tax_jurisdiction ?? null };

  // Real payment: PullBid Live keeps the card amount minus the seller's earnings; the earnings go to the seller's account.
  let platformShare: number | null = null;
  if (p.environment === "live") {
    const row = await db.from("pickup_checkouts").select("seller_payout_cents").eq("order_id", orderId).single();
    platformShare = row.error ? null : pickupPlatformShare(breakdown.totalCents, cents(row.data.seller_payout_cents));
    if (platformShare === null || !sellerAccount) { await abandon(); return { ok: false, unavailable: false, error: "The price couldn't be worked out. No payment was taken. Please try again." }; }
  }
  let session: Stripe.Checkout.Session;
  try {
    // Stripe's shortest payment window is 30 minutes; the hold in the database outlasts it slightly.
    const expiresAt = Math.min(Math.floor(Date.now() / 1000) + 30 * 60 + 20, Math.floor(new Date(q.expires_at).getTime() / 1000) - 20);
    const line = (name: string, amount: number) => ({ quantity: 1, price_data: { currency: "usd", unit_amount: amount, product_data: { name: name.slice(0, 250) } } });
    session = await stripe.checkout.sessions.create({
      mode: "payment", ui_mode: "embedded_page", payment_method_types: ["card"], expires_at: expiresAt, client_reference_id: orderId, return_url: p.returnUrl.replace("{ORDER}", orderId),
      ...(p.customerId ? { customer: p.customerId } : {}),
      // The payment form cannot show a negative line, so with wallet credit it shows the one amount the card pays; every line is on our page and receipt.
      line_items: breakdown.creditCents > 0 ? [line(`${title} (balance after ${(breakdown.creditCents / 100).toFixed(2)} USD wallet credit)`, breakdown.totalCents)] : [
        line(title, breakdown.merchandiseCents),
        ...(breakdown.protectionFeeCents > 0 ? [line("Local Pickup Protection fee", breakdown.protectionFeeCents)] : []),
        ...(breakdown.processingFeeCents > 0 ? [line("Card processing", breakdown.processingFeeCents)] : []),
        ...(breakdown.taxCents > 0 ? [line(`Sales tax (${breakdown.taxJurisdiction ?? "pickup location"})`, breakdown.taxCents)] : []),
      ],
      metadata: { pickup_order_id: orderId, environment: p.environment },
      payment_intent_data: { description: `Local Pickup: ${title}`.slice(0, 250), metadata: { pickup_order_id: orderId },
        ...(platformShare !== null && sellerAccount ? { application_fee_amount: platformShare, transfer_data: { destination: sellerAccount } } : {}) },
    }, { idempotencyKey: `pickup_cs_${orderId}` });
  } catch (e) {
    console.error("[pickup-checkout] session", (e as Error).message);
    await abandon();
    return { ok: false, unavailable: false, error: "The payment form couldn't be opened. No payment was taken. Please try again." };
  }
  if (session.livemode !== (p.environment === "live") || session.amount_total !== breakdown.totalCents || session.currency !== "usd" || !session.client_secret) {
    try { await stripe.checkout.sessions.expire(session.id); } catch { /* expires by itself */ }
    await abandon();
    return { ok: false, unavailable: false, error: "Payment couldn't be started safely. No payment was taken. Please try again." };
  }
  const attached = await db.rpc("pickup_checkout_attach", { _order_id: orderId, _session_reference: session.id });
  if (attached.error) { try { await stripe.checkout.sessions.expire(session.id); } catch { /* */ } await abandon(); return refuse(attached.error); }
  return { ok: true, orderId, clientSecret: session.client_secret, breakdown };
}

export type PickupSettle = { outcome: "paid"; orderId: string; taxRecorded: boolean } | { outcome: "pending" } | { outcome: "returned"; orderId: string; reason: string } | { outcome: "not_pickup" };
/**
 * Called by the signed payment notification and by the return page. Trusts nothing from the caller but the session id:
 * the session and its payment are read back from the card processor. A payment the rules refuse (wrong amount, ended
 * checkout, identity no longer valid, programme switched off) is sent back in full straight away.
 * Settling never depends on the Owner's switch: a payment made while checkout was open is always honoured or returned.
 */
export async function settlePickupSession(db: Db, stripe: Stripe, sessionId: string, environment: PickupEnv, expectedOrderId?: string): Promise<PickupSettle> {
  if (!(await pickupSettleOpen(environment))) return { outcome: "pending" };
  const live = environment === "live";
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  const orderId = session.metadata?.["pickup_order_id"];
  if (typeof orderId !== "string" || !/^[0-9a-f-]{36}$/i.test(orderId)) return { outcome: "not_pickup" };
  // A buyer's return visit may only confirm the payment session saved for that exact order.
  if (expectedOrderId !== undefined) {
    if (orderId !== expectedOrderId) return { outcome: "pending" };
    const saved = await db.from("pickup_checkouts").select("session_reference").eq("order_id", expectedOrderId).maybeSingle();
    if (saved.error || (saved.data as any)?.session_reference !== session.id) return { outcome: "pending" };
  }
  if (session.livemode !== live || session.payment_status !== "paid") return { outcome: "pending" };
  const piId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!piId) return { outcome: "pending" };
  const pi = await stripe.paymentIntents.retrieve(piId);
  if (pi.status !== "succeeded" || pi.livemode !== session.livemode) return { outcome: "pending" };
  const paid = await db.rpc("pickup_checkout_paid", { _order_id: orderId, _payment_reference: pi.id, _paid_cents: pi.amount_received, _currency: pi.currency, _environment: environment });
  if (paid.error) {
    const msg = String(paid.error.message ?? "");
    if (!/PICKUP_PAYMENT_REJECTED/.test(msg)) throw new Error(`pickup settlement failed: ${paid.error.code ?? ""} ${msg}`);
    // The whole payment goes back; on a real payment the seller's share and PullBid Live's share return with it.
    const routed = !!(pi as { transfer_data?: { destination?: unknown } | null }).transfer_data?.destination;
    const refund = await stripe.refunds.create({ payment_intent: pi.id, reason: "requested_by_customer", metadata: { pickup_order_id: orderId, kind: "payment_returned" }, ...(routed ? { reverse_transfer: true, refund_application_fee: true } : {}) }, { idempotencyKey: `pickup_return_${pi.id}` });
    if (refund.status === "failed" || refund.status === "canceled") throw new Error("pickup payment could not be sent back; needs staff review");
    const reason = msg.replace(/^.*PICKUP_PAYMENT_REJECTED:\s*/, "");
    const rec = await db.rpc("pickup_checkout_returned", { _order_id: orderId, _payment_reference: pi.id, _refund_reference: refund.id, _reason: reason });
    if (rec.error && !/order not found/.test(String(rec.error.message))) throw new Error(`pickup return not recorded: ${rec.error.message}`);
    return { outcome: "returned", orderId, reason };
  }
  // Tell the tax service the sale really happened, so the tax it worked out appears in the tax reports. Retried on every replay until it sticks.
  const r = paid.data as any;
  let taxRecorded = cents(r.tax_cents) === 0 || !!r.tax_transaction_reference;
  if (!taxRecorded && r.tax_reference) {
    try {
      const tx = await stripe.tax.transactions.createFromCalculation({ calculation: String(r.tax_reference), reference: `pickup-${orderId}` }, { idempotencyKey: `pickup_tax_${orderId}` });
      const saved = await db.rpc("pickup_checkout_tax_recorded", { _order_id: orderId, _tax_transaction_reference: tx.id });
      taxRecorded = !saved.error;
    } catch (e) { console.error("[pickup-checkout] tax record", (e as Error).message); }
  }
  return { outcome: "paid", orderId, taxRecorded };
}

/**
 * Missed-notice recovery, run by the server every minute and never by a browser: every checkout still waiting for
 * payment is read back from the card processor using the session saved for that order, and settled through the same
 * once-only database step the signed notice uses. A checkout whose payment is not complete stays untouched.
 */
export async function recoverPickupPayments(db: Db, stripe: Stripe, environment: PickupEnv = "sandbox", limit = 25): Promise<{ checked: number; paid: number; returned: number; failed: number }> {
  const out = { checked: 0, paid: 0, returned: 0, failed: 0 };
  if (!(await pickupSettleOpen(environment))) return out;
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data, error } = await db.from("pickup_checkouts").select("order_id, session_reference").eq("status", "quoted").eq("environment", environment)
    .not("session_reference", "is", null).gte("created_at", since).order("created_at", { ascending: true }).limit(limit);
  if (error) return out;
  for (const row of (data ?? []) as { order_id: string; session_reference: string }[]) {
    out.checked++;
    try {
      const r = await settlePickupSession(db, stripe, row.session_reference, environment, row.order_id);
      if (r.outcome === "paid") out.paid++; else if (r.outcome === "returned") out.returned++;
    } catch (e) { out.failed++; console.error("[pickup-recovery]", (e as Error).message); }
  }
  return out;
}

export type PickupRefundResult = { ok: true; refundedCents: number; cardCents: number; walletCents: number; already: boolean } | { ok: false; pending: boolean; error: string };
/**
 * Sends money back on a paid pickup, in parts (item, protection fee, sales tax). Recorded only once the card processor
 * confirms it. Sales tax is returned in full or not at all, and the tax service is told, so tax records stay exact.
 */
export async function refundPickup(db: Db, stripe: Stripe, p: { orderId: string; merchandiseCents: number; feeCents: number; processingCents?: number; tax: "all" | "none"; reason: string; key: string }): Promise<PickupRefundResult> {
  const row = await db.from("pickup_checkouts").select("environment,commission_cents,status,payment_reference,merchandise_cents,protection_fee_cents,processing_fee_cents,refunded_merchandise_cents,refunded_fee_cents,refunded_processing_cents,tax_cents,refunded_tax_cents,tax_transaction_reference,total_cents,credit_applied_cents,restored_credit_cents").eq("order_id", p.orderId).maybeSingle();
  if (row.error || !row.data) return { ok: false, pending: false, error: "This pickup payment was not found." };
  const c = row.data as any;
  if (c.status !== "paid" || !c.payment_reference) return { ok: false, pending: false, error: "This pickup was not paid." };
  // A refund goes back through the payment account that took the payment; a real one only from the published site.
  if ((c.environment !== "sandbox" && c.environment !== "live") || !(await pickupSettleOpen(c.environment))) return { ok: false, pending: false, error: "This refund can't be sent from here. Nothing was changed." };
  const taxCents = p.tax === "all" ? cents(c.tax_cents) - cents(c.refunded_tax_cents) : 0;
  const processingCents = Math.round(p.processingCents ?? 0);
  const amount = p.merchandiseCents + p.feeCents + processingCents + taxCents;
  if (!Number.isInteger(amount) || amount <= 0 || p.merchandiseCents < 0 || p.feeCents < 0 || processingCents < 0) return { ok: false, pending: false, error: "The refund amount is not valid." };
  // Checked before any money moves: no part may go back for more than was paid for it.
  if (cents(c.refunded_merchandise_cents) + p.merchandiseCents > cents(c.merchandise_cents) || cents(c.refunded_fee_cents) + p.feeCents > cents(c.protection_fee_cents) || cents(c.refunded_processing_cents) + processingCents > cents(c.processing_fee_cents)) return { ok: false, pending: false, error: "A refund cannot be more than was paid." };
  // The card gets back at most what the card paid; anything beyond that was paid with wallet credit and returns to the wallet.
  const split = splitPickupRefund({ amountCents: amount, cardPaidCents: cents(c.total_cents), refundedSoFarCents: cents(c.refunded_merchandise_cents) + cents(c.refunded_fee_cents) + cents(c.refunded_tax_cents) + cents(c.refunded_processing_cents), creditUsedCents: cents(c.credit_applied_cents), creditRestoredCents: cents(c.restored_credit_cents) });
  if (!split) return { ok: false, pending: false, error: "A refund cannot be more than was paid." };
  // Real payment: the seller's share of the refunded item price is taken back from the seller's account first, and
  // confirmed, before any money goes to the buyer (Owner rule). If it cannot be taken back, nothing is refunded here.
  let tookBack = false;
  if (c.environment === "live" && p.merchandiseCents > 0) {
    const takeBack = pickupSellerTakeBack({ commissionCents: cents(c.commission_cents), merchandiseCents: cents(c.merchandise_cents), refundedMerchandiseCents: cents(c.refunded_merchandise_cents) }, p.merchandiseCents);
    if (takeBack > 0) {
      try {
        const pi = await stripe.paymentIntents.retrieve(String(c.payment_reference), { expand: ["latest_charge"] });
        const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
        const transferId = typeof charge?.transfer === "string" ? charge.transfer : charge?.transfer?.id;
        if (!pi.livemode || !transferId) throw new Error("the seller transfer for this payment was not found");
        const rv = await stripe.transfers.createReversal(transferId, { amount: takeBack, metadata: { pickup_order_id: p.orderId, kind: "pickup_refund_take_back" } }, { idempotencyKey: `pickup_takeback_${p.orderId}_${p.key}` });
        if (rv.amount !== takeBack) throw new Error("the seller's share was not taken back in full");
        tookBack = true;
      } catch (e) {
        console.error("[pickup-checkout] seller take-back", (e as Error).message);
        return { ok: false, pending: false, error: "The seller's share could not be taken back, so no refund was sent. Nothing was changed; this needs Owner review." };
      }
    }
  }
  let refund: { id: string; status: string | null };
  if (split.cardCents === 0) refund = { id: `wallet_${p.orderId}_${p.key}`, status: "succeeded" };
  else try {
    refund = await stripe.refunds.create({ payment_intent: String(c.payment_reference), amount: split.cardCents, metadata: { pickup_order_id: p.orderId, kind: "pickup_refund" } }, { idempotencyKey: `pickup_refund_${p.orderId}_${p.key}` });
  } catch (e) { console.error("[pickup-checkout] refund", (e as Error).message); return { ok: false, pending: false, error: tookBack ? "The refund could not be sent. The seller's share is already back with PullBid Live and the buyer has not been refunded; this needs Owner review." : "The refund could not be sent. Nothing was changed." }; }
  if (refund.status !== "succeeded") return { ok: false, pending: refund.status === "pending", error: refund.status === "pending" ? "The refund is on its way; it will be recorded once the card processor confirms it." : "The card processor refused the refund. Nothing was changed." };
  let reversal: string | null = null;
  if (taxCents > 0 && c.tax_transaction_reference) {
    try { reversal = (await stripe.tax.transactions.createReversal({ mode: "full", original_transaction: String(c.tax_transaction_reference), reference: `pickup-${p.orderId}-reversal` }, { idempotencyKey: `pickup_taxrev_${p.orderId}` })).id; }
    catch (e) { console.error("[pickup-checkout] tax reversal", (e as Error).message); }
  }
  const rec = await db.rpc("pickup_checkout_refund", { _order_id: p.orderId, _merchandise_cents: p.merchandiseCents, _fee_cents: p.feeCents, _tax_cents: taxCents, _refund_reference: refund.id, _tax_reversal_reference: reversal, _reason: p.reason, _processing_cents: processingCents, _credit_cents: split.creditCents });
  if (rec.error) { const r = refuse(rec.error); return { ok: false, pending: false, error: r.error }; }
  return { ok: true, refundedCents: amount, cardCents: split.cardCents, walletCents: split.creditCents, already: !!(rec.data as any)?.already };
}

/** The buyer leaves before paying: the payment form is closed and the item is free again. */
export async function cancelPickupCheckout(db: Db, stripe: Stripe, buyerId: string, orderId: string): Promise<{ ok: true } | { ok: false; unavailable: boolean; error: string }> {
  const { data, error } = await db.rpc("pickup_checkout_cancel", { _order_id: orderId, _buyer: buyerId });
  if (error) return refuse(error);
  const s = (data as any)?.session as string | null;
  if (s && !(data as any)?.already) { try { await stripe.checkout.sessions.expire(s); } catch { /* already closed */ } }
  return { ok: true };
}

export async function pickupReceipt(db: Db, userId: string, orderId: string): Promise<{ ok: true; receipt: PickupReceipt; session: string | null } | { ok: false; unavailable: boolean; error: string }> {
  const { data, error } = await db.rpc("pickup_checkout_receipt", { _order_id: orderId, _user: userId });
  if (error) return refuse(error);
  const r = data as any, buyer = r.role === "buyer";
  const receipt: PickupReceipt = {
    orderId: String(r.order_id), title: String(r.title ?? "Local Pickup item"), status: r.status, role: buyer ? "buyer" : "seller", test: !!r.test,
    merchandiseCents: cents(r.merchandise_cents), paidAt: r.paid_at ?? null, createdAt: String(r.created_at), refundedMerchandiseCents: cents(r.refunded_merchandise_cents),
    ...(buyer ? {
      protectionFeeCents: cents(r.protection_fee_cents), creditAppliedCents: cents(r.credit_applied_cents), restoredCreditCents: cents(r.restored_credit_cents), processingFeeCents: cents(r.processing_fee_cents), refundedProcessingCents: cents(r.refunded_processing_cents), taxCents: r.tax_cents == null ? null : cents(r.tax_cents), totalCents: r.total_cents == null ? null : cents(r.total_cents),
      taxJurisdiction: r.tax_jurisdiction ?? null, refundedFeeCents: cents(r.refunded_fee_cents), refundedTaxCents: cents(r.refunded_tax_cents), refundedTotalCents: cents(r.refunded_total_cents),
      closedReason: r.closed_reason ?? null, refunds: ((r.refunds ?? []) as any[]).map((x) => ({ at: String(x.at), cents: cents(x.cents), reason: String(x.reason) })),
    } : { commissionCents: cents(r.commission_kept_cents ?? r.commission_cents), sellerPayoutCents: cents(r.seller_earnings_after_refunds_cents ?? r.seller_payout_cents) }),
  };
  let session: string | null = null;
  if (buyer && receipt.status === "quoted") { const s = await db.from("pickup_checkouts").select("session_reference").eq("order_id", orderId).maybeSingle(); session = (s.data as any)?.session_reference ?? null; }
  return { ok: true, receipt, session };
}

export async function pickupTaxSummary(db: Db): Promise<Record<string, { collectedCents: number; refundedCents: number; heldCents: number; orders: number }> | null> {
  const { data, error } = await db.rpc("pickup_tax_summary");
  if (error) return null;
  return Object.fromEntries(Object.entries((data ?? {}) as Record<string, any>).map(([k, v]) => [k, { collectedCents: cents(v.collected_cents), refundedCents: cents(v.refunded_cents), heldCents: cents(v.held_cents), orders: cents(v.orders) }]));
}

export type PickupSales = { creditAppliedCents: number; restoredCreditCents: number; cardCents: number; orders: number; merchandiseCents: number; refundedMerchandiseCents: number; commissionCents: number; sellerEarningsCents: number; processingFeeCents: number; refundedProcessingCents: number; protectionFeeCents: number; refundedFeeCents: number };
/** Owner view: paid pickup sales per payment environment (test payments are never mixed with real ones). */
export async function pickupSalesSummary(db: Db): Promise<Record<string, PickupSales> | null> {
  const { data, error } = await db.rpc("pickup_sales_summary");
  if (error) return null;
  return Object.fromEntries(Object.entries((data ?? {}) as Record<string, any>).map(([k, v]) => [k, { orders: cents(v.orders), merchandiseCents: cents(v.merchandise_cents), refundedMerchandiseCents: cents(v.refunded_merchandise_cents),
    commissionCents: cents(v.commission_kept_cents ?? v.commission_cents), sellerEarningsCents: cents(v.seller_earnings_after_refunds_cents ?? v.seller_earnings_cents), processingFeeCents: cents(v.processing_fee_cents), refundedProcessingCents: cents(v.refunded_processing_cents),
    protectionFeeCents: cents(v.protection_fee_cents), refundedFeeCents: cents(v.refunded_fee_cents), creditAppliedCents: cents(v.credit_applied_cents), restoredCreditCents: cents(v.restored_credit_cents), cardCents: cents(v.card_cents) }]));
}

/** Signed payment notifications for pickup checkouts. A notice is applied only when it is of the same kind (test or real) as the address it arrived on. */
export async function handlePickupStripeEvent(event: { type: string; livemode: boolean; data: { object: any } }, env: PickupEnv): Promise<Response | null> {
  const obj = event.data.object;
  if (typeof obj?.metadata?.pickup_order_id !== "string") return null;
  if (event.livemode !== (env === "live") || !(await pickupSettleOpen(env))) return Response.json({ received: true, ignored: "pickup_not_here" });
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return Response.json({ received: true });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { createStripeClient } = await import("@/lib/paymentClients.server");
  const r = await settlePickupSession(supabaseAdmin, createStripeClient(env), String(obj.id), env);
  return Response.json({ received: true, pickup: r.outcome });
}
