/**
 * Live Smart Checkout with the payment provider (server only). The pure rules are in liveSmartCheckout.ts.
 * Per buyer per show: recorded consent, a card hold for each win (raised only when the provider confirms the hold can
 * be raised, otherwise a separate hold), capture at the end of the show for fully authorized wins only, unused holds
 * released. An order becomes paid only on the provider's signed capture notice. Off unless the database switch is on
 * and this is an isolated test copy or the Owner released it (LIVE_SMART_CHECKOUT_RELEASED).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getStripe } from "@/lib/paymentClients.server";
import { calculateFees } from "@/lib/stripe.server";
import { teamTestBackend } from "@/lib/teamTestEnvironment";
import { HOLD_RELEASE_NOTICE, SMART_CHECKOUT_CONSENT, captureConfirmed, confirmedAuthorizationDecline, finalizeBatch, incrementEligible, incrementRefusalFallback, mustSettleNow, planWin, type Batch } from "@/lib/liveSmartCheckout";
import { sellerAccountTable, sellerSalesOpenHere } from "@/lib/sellerSalesGate.server";
import { verifyBuyerPayment, verifyConnectOwner } from "@/lib/stripeOwnership";

const db = supabaseAdmin as any;
export const SMART_CHECKOUT_RELEASE_SETTING = "LIVE_SMART_CHECKOUT_RELEASED";
export const SMART_CHECKOUT_KIND = "live_smart_checkout";
const RECONCILING = "Payment reconciliation required; do not retry yet.";
class CheckoutPersistenceError extends Error {}
async function checkedWrite(query: PromiseLike<{ error?: unknown }>) {
  const result = await query;
  if (result.error) throw new CheckoutPersistenceError(RECONCILING);
}
const NOT_ELIGIBLE = "not eligible for the requested card features";

export type WinResult =
  | { status: "authorized"; paymentIntentId: string }
  | { status: "requires_action"; clientSecret: string; paymentIntentId: string }
  | { status: "failed"; message: string };

export async function smartCheckoutOn(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (!(teamTestBackend(env) || env[SMART_CHECKOUT_RELEASE_SETTING] === "true")) return false;
  const { data } = await db.from("live_checkout_settings").select("enabled").maybeSingle();
  return data?.enabled === true;
}

async function log(sessionId: string, kind: string, o: { batchId?: string | null; orderId?: string | null; amountCents?: number | null; detail?: Record<string, unknown> } = {}) {
  const { error } = await db.from("live_checkout_events").insert({ session_id: sessionId, batch_id: o.batchId ?? null, order_id: o.orderId ?? null, kind, amount_cents: o.amountCents ?? null, detail: o.detail ?? {} });
  if (error) console.error("live checkout history not saved", kind, error.code);
}
async function notify(userId: string, body: string, link: string, type = "order") {
  const { error } = await db.from("notifications").insert({ user_id: userId, type, body, link });
  if (error) console.error("live checkout notice refused", error.code);
}
async function withClaim<T>(sessionId: string, run: () => Promise<T>, busy: () => T): Promise<T> {
  const token = crypto.randomUUID();
  for (let i = 0; i < 40; i++) {
    const { data } = await db.rpc("live_checkout_claim", { _session: sessionId, _token: token });
    if (data === true) { try { return await run(); } finally { await db.rpc("live_checkout_unclaim", { _session: sessionId, _token: token }); } }
    await new Promise((r) => setTimeout(r, 500));
  }
  return busy();
}
async function cardRow(userId: string, rowId?: string | null) {
  let q = db.from("buyer_payment_methods").select("id,stripe_customer_id,stripe_payment_method_id,brand,last4").eq("user_id", userId);
  q = rowId ? q.eq("id", rowId) : q.eq("is_default", true);
  const { data } = await q.maybeSingle();
  return data as { id: string; stripe_customer_id: string; stripe_payment_method_id: string; brand: string | null; last4: string | null } | null;
}

/** The buyer's informed consent for one show, with the card it covers. Nothing is held or charged here. */
export async function recordConsent(userId: string, streamId: string, paymentMethodRowId?: string | null) {
  if (!(await smartCheckoutOn())) throw new Error("Smart Checkout is not switched on.");
  const { data: stream } = await db.from("live_streams").select("id,seller_id,status,mode").eq("id", streamId).maybeSingle();
  if (!stream || stream.status === "ended") throw new Error("This show is not open.");
  if (stream.seller_id === userId) throw new Error("Hosts do not bid in their own show.");
  const card = await cardRow(userId, paymentMethodRowId);
  if (!card) throw new Error("Save a card before bidding.");
  const stripe = getStripe();
  await verifyBuyerPayment(stripe, card.stripe_customer_id, card.stripe_payment_method_id, userId);
  const funding = await stripe.paymentMethods.retrieve(card.stripe_payment_method_id).then((m) => m.card?.funding ?? null).catch(() => null);
  const { data: existing } = await db.from("live_checkout_sessions").select("id,status").eq("stream_id", streamId).eq("buyer_id", userId).maybeSingle();
  if (existing) {
    if (existing.status === "open") await db.from("live_checkout_sessions").update({ payment_method_row: card.id, card_funding: funding }).eq("id", existing.id);
    return { sessionId: existing.id as string };
  }
  const { data: made, error } = await db.from("live_checkout_sessions").insert({ stream_id: streamId, buyer_id: userId, seller_id: stream.seller_id, consent_text: SMART_CHECKOUT_CONSENT, payment_method_row: card.id, card_funding: funding }).select("id").maybeSingle();
  if (error || !made) {
    const { data: again } = await db.from("live_checkout_sessions").select("id").eq("stream_id", streamId).eq("buyer_id", userId).maybeSingle();
    if (!again) throw new Error("Could not record your consent. Try again.");
    return { sessionId: again.id as string };
  }
  await log(made.id, "consent", { detail: { card_funding: funding, card: card.id } });
  return { sessionId: made.id as string };
}

async function declined(session: any, item: any, order: any, message: string, detail: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  await checkedWrite(db.from("orders").update({ payment_status: "failed", payment_failure_count: (order.payment_failure_count || 0) + 1, payment_failed_at: nowIso }).eq("id", order.id).neq("payment_status", "paid"));
  await checkedWrite(db.from("live_checkout_items").update({ state: "declined", attempts: (item.attempts ?? 0) + 1, failure_message: message.slice(0, 300), updated_at: nowIso }).eq("id", item.id));
  // The server-side bid gate: no end time, lifted only when the win is paid for or cancelled.
  await checkedWrite(db.from("live_bid_blocks").upsert({ stream_id: session.stream_id, user_id: session.buyer_id, reason: "payment_failed", expires_at: null }, { onConflict: "stream_id,user_id" }));
  await notify(session.buyer_id, `Your card hold for "${order.title}" was declined. Nothing was charged. Fix the payment in the show to keep bidding.`, `/live/${session.stream_id}`, "payment_failed");
  await log(session.id, "declined", { orderId: order.id, detail: { message, ...detail } });
}
async function clearBlockIfResolved(session: any) {
  const { count, error } = await db.from("live_checkout_items").select("id", { count: "exact", head: true }).eq("session_id", session.id).eq("state", "declined");
  if (error || count === null || count === undefined) throw new CheckoutPersistenceError(RECONCILING);
  if (count === 0) await db.from("live_bid_blocks").delete().eq("stream_id", session.stream_id).eq("user_id", session.buyer_id).eq("reason", "payment_failed");
}

type Authorized = { intent: any; supportsIncrement: boolean; captureBefore: string | null };
function readHold(intent: any): Authorized {
  const card = typeof intent.latest_charge === "object" ? intent.latest_charge?.payment_method_details?.card : null;
  return {
    intent,
    supportsIncrement: incrementEligible({ status: intent.status, capture_method: intent.capture_method, incremental_authorization_status: card?.incremental_authorization?.status ?? null }),
    captureBefore: card?.capture_before ? new Date(Number(card.capture_before) * 1000).toISOString() : null,
  };
}

/** A new hold for exactly this win. Asks for a raisable hold only where the provider has not already refused the feature. */
async function newHold(stripe: any, p: { amount: number; applicationFee: number; customer: string; paymentMethod: string; destination: string; metadata: Record<string, string>; key: string }): Promise<Authorized> {
  const { data: settings } = await db.from("live_checkout_settings").select("increment_requestable").maybeSingle();
  const base = {
    amount: p.amount, currency: "usd", customer: p.customer, payment_method: p.paymentMethod, off_session: true, confirm: true,
    capture_method: "manual", application_fee_amount: p.applicationFee, transfer_data: { destination: p.destination }, metadata: p.metadata, expand: ["latest_charge"],
  };
  if (settings?.increment_requestable !== false) {
    try {
      const intent = await stripe.paymentIntents.create({ ...base, payment_method_options: { card: { request_incremental_authorization: "if_available" } } }, { idempotencyKey: `${p.key}:raisable` });
      if (settings?.increment_requestable == null) await db.from("live_checkout_settings").update({ increment_requestable: true, increment_checked_at: new Date().toISOString() }).eq("id", true);
      return readHold(intent);
    } catch (e: any) {
      if (!String(e?.raw?.message ?? e?.message ?? "").includes(NOT_ELIGIBLE)) throw e;
      // The provider says this account cannot raise holds: remember it, drop the unused attempt, fall back to separate holds.
      await db.from("live_checkout_settings").update({ increment_requestable: false, increment_checked_at: new Date().toISOString() }).eq("id", true);
      const stray = e?.raw?.payment_intent?.id ?? e?.payment_intent?.id;
      if (stray) await stripe.paymentIntents.cancel(stray).catch(() => null);
    }
  }
  return readHold(await stripe.paymentIntents.create(base, { idempotencyKey: `${p.key}:separate` }));
}

/** Places (or raises) the hold for one won item. Never marks anything paid. */
export async function authorizeWin(p: { orderId: string; userId: string; paymentMethodRowId?: string | null }): Promise<WinResult> {
  if (!sellerSalesOpenHere()) return { status: "failed", message: "Live sales are not open yet." };
  const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,title,amount,shipping_amount,status,payment_status,stream_id,stripe_payment_intent_id,commission_rate,payment_failure_count,quantity,ship_country,ship_address,ship_city,ship_state,ship_zip").eq("id", p.orderId).maybeSingle();
  if (!order || order.buyer_id !== p.userId || !order.stream_id) return { status: "failed", message: "Order not found" };
  if (order.payment_status === "paid") return { status: "authorized", paymentIntentId: order.stripe_payment_intent_id ?? "" };
  if (order.status === "cancelled" || ["cancelled", "refunded"].includes(order.payment_status || "")) return { status: "failed", message: "This win was cancelled; nothing will be charged." };
  const { data: session } = await db.from("live_checkout_sessions").select("*").eq("stream_id", order.stream_id).eq("buyer_id", p.userId).maybeSingle();
  if (!session) return { status: "failed", message: "Review and accept Smart Checkout for this show first." };
  if (session.status !== "open") return { status: "failed", message: "This show has ended; unpaid wins were released." };
  await db.from("live_checkout_items").upsert({ session_id: session.id, order_id: order.id, title: order.title }, { onConflict: "order_id", ignoreDuplicates: true });

  return withClaim<WinResult>(session.id, async () => {
    const { data: item } = await db.from("live_checkout_items").select("*").eq("order_id", order.id).maybeSingle();
    if (!item) return { status: "failed", message: "Could not prepare this payment." };
    if (item.failure_message === RECONCILING) return { status: "failed", message: RECONCILING };
    if (item.state === "authorized" || item.state === "captured") return order.stripe_payment_intent_id && ["authorized", "paid"].includes(order.payment_status) ? { status: "authorized", paymentIntentId: order.stripe_payment_intent_id } : { status: "failed", message: RECONCILING };
    if (item.state === "excluded" || item.state === "released") return { status: "failed", message: "This win was released; nothing will be charged." };
    const { claimLiveWinPayment } = await import('./liveWinPayment.server');
    if (!await claimLiveWinPayment(db, order.id, p.userId)) return { status: 'failed', message: 'Payment is only available during the live show. Any existing hold is being reconciled.' };
    const stripe = getStripe();
    // After a decline the retry uses the card the buyer chose, else a card they saved since the decline, else their current default.
    let retryRow: string | null = null;
    if (!p.paymentMethodRowId && item.state === "declined") {
      const { data: newer } = await db.from("buyer_payment_methods").select("id").eq("user_id", p.userId).gt("created_at", item.updated_at).order("created_at", { ascending: false }).limit(1);
      retryRow = newer?.[0]?.id ?? null;
    }
    const card = await cardRow(p.userId, p.paymentMethodRowId ?? retryRow ?? (item.state === "declined" ? null : session.payment_method_row));
    if (!card) return { status: "failed", message: "Save a card to pay for this win." };
    let providerAttempted = false;
    let recordedIntentId: string | null = null;
    try {
      const { data: seller } = await db.from(sellerAccountTable()).select("stripe_account_id,charges_enabled,country").eq("seller_id", order.seller_id).maybeSingle();
      if (!seller?.charges_enabled) return { status: "failed", message: "Seller is not ready to accept payments" };
      const { assertSellerPayoutControlled } = await import("./payoutControl.server"); await assertSellerPayoutControlled(order.seller_id);
      await verifyBuyerPayment(stripe, card.stripe_customer_id, card.stripe_payment_method_id, p.userId);
      await verifyConnectOwner(stripe, seller.stripe_account_id, order.seller_id);
      const { applyLiveCardShipping } = await import("./shippingEnforce.server"); await applyLiveCardShipping(supabaseAdmin, order);
      const totalCents = Math.round(Number(order.amount) * 100), shippingCents = Math.round(Number(order.shipping_amount || 0) * 100), itemCents = Math.max(0, totalCents - shippingCents);
      const { data: canBuy } = await db.rpc("buyer_can_purchase", { _user_id: p.userId, _amount_cents: totalCents });
      if (canBuy === false) { await declined(session, item, order, "Account restricted", {}); return { status: "failed", message: "Your account is currently restricted from bidding/purchases." }; }
      const funding = await stripe.paymentMethods.retrieve(card.stripe_payment_method_id).then((m) => m.card?.funding ?? null).catch(() => null);
      if (card.id !== session.payment_method_row) await db.from("live_checkout_sessions").update({ payment_method_row: card.id, card_funding: funding }).eq("id", session.id);
      const { quoteLivePayment } = await import("./liveOfferPayment.server");
      const q = await quoteLivePayment(supabaseAdmin, { buyerId: p.userId, sellerId: order.seller_id, streamId: order.stream_id, itemCents, shippingCents, cardFunding: funding, shipTo: order, orderRef: String(order.id) });
      const { allocateOrderCommissions } = await import("./feePolicy.server");
      const rateByOrder = new Map<string, number>();
      const commissionCents = (await allocateOrderCommissions(supabaseAdmin, order.seller_id, [{ id: order.id, itemCents }], true, undefined, rateByOrder)).get(order.id) ?? 0;
      const appFee = (x: { commission: number; sellerProc: number; proc: number; ship: number; tax: number }) => x.commission + x.sellerProc + x.proc + x.ship + x.tax;
      const thisFee = q.platformFeeCents + q.intlFeeCents + appFee({ commission: commissionCents, sellerProc: q.sellerProcessingFeeCents, proc: q.buyerProcessingFeeCents, ship: q.shippingCents, tax: q.taxCents });

      const itemFields = {
        item_cents: itemCents, shipping_cents: q.shippingCents, tax_cents: q.taxCents, processing_cents: q.buyerProcessingFeeCents, total_cents: q.totalCents,
        commission_cents: commissionCents, seller_processing_cents: q.sellerProcessingFeeCents, company_processing_cents: q.companyProcessingFeeCents,
      };
      const orderFields = {
        seller_stripe_account_id: seller.stripe_account_id,
        ...(rateByOrder.has(order.id) ? { commission_rate: rateByOrder.get(order.id) } : {}),
        commission_amount: commissionCents / 100, seller_payout_amount: Math.max(0, itemCents - commissionCents - q.sellerProcessingFeeCents) / 100,
        final_charged_total_cents: q.totalCents, platform_fee_cents: 0, processing_fee_cents: q.processingFeeCents, buyer_processing_fee_cents: q.buyerProcessingFeeCents,
        seller_processing_fee_cents: q.sellerProcessingFeeCents, fee_split_mode: q.feeSplitMode, fee_index: null, fee_absorbed_by: q.buyerProcessingFeeCents > 0 ? "buyer" : "seller",
        tax_cents: q.taxCents, taxable_subtotal_cents: q.tax.taxableSubtotalCents, tax_rate_bps: q.tax.taxRateBps, tax_jurisdiction: q.tax.jurisdiction, tax_provider: q.tax.provider, tax_country: q.tax.country, tax_state: q.tax.state,
        tax_reconciliation_status: "pending", tax_reconciliation_details: { authorized_cents: q.totalCents, item_cents: itemCents, shipping_cents: q.shippingCents, tax_cents: q.taxCents, company_processing_fee_cents: q.companyProcessingFeeCents },
      };
      const { data: openBatches } = await db.from("live_checkout_batches").select("*").eq("session_id", session.id).eq("status", "open").eq("stripe_payment_method_id", card.stripe_payment_method_id).order("created_at", { ascending: false });
      const candidate = ((openBatches ?? []) as any[]).find((b) => b.supports_increment) ?? null;
      const asBatch = (b: any): Batch => ({ id: b.id, status: "open", authorizedCents: b.authorized_cents, supportsIncrement: b.supports_increment, authorizedAtMs: Date.parse(b.created_at), captureBeforeMs: b.capture_before ? Date.parse(b.capture_before) : null, items: [] });
      const plan = planWin(candidate ? asBatch(candidate) : null, q.totalCents, Date.now());
      const key = `lsc:${order.id}:${item.attempts ?? 0}:${card.stripe_payment_method_id}:${q.totalCents}`;
      let batchId = "", intentId = "";
      let raisedHere = false;
      let separateFallbackFrom: string | null = null;
      if (plan.action === "increment" && candidate) {
        const { data: inBatch } = await db.from("live_checkout_items").select("commission_cents,seller_processing_cents,processing_cents,shipping_cents,tax_cents").eq("batch_id", candidate.id).eq("state", "authorized");
        const priorFee = ((inBatch ?? []) as any[]).reduce((a, i) => a + appFee({ commission: i.commission_cents, sellerProc: i.seller_processing_cents, proc: i.processing_cents, ship: i.shipping_cents, tax: i.tax_cents }), 0);
        await checkedWrite(db.from("live_checkout_items").update({ failure_message: RECONCILING }).eq("id", item.id));
        // Raising a hold: if the bank refuses, the earlier hold stays exactly as it was.
        providerAttempted = true;
        let raised: any = null;
        try {
          raised = await stripe.paymentIntents.incrementAuthorization(candidate.stripe_payment_intent_id, { amount: plan.newTotalCents, application_fee_amount: priorFee + thisFee }, { idempotencyKey: `${key}:raise` });
        } catch (raiseError) {
          // Fallback: confirm with the provider that the earlier hold is untouched, then place a separate hold for this win only.
          const earlier = await stripe.paymentIntents.retrieve(candidate.stripe_payment_intent_id).catch(() => null);
          if (incrementRefusalFallback(earlier, candidate.authorized_cents) !== "separate_hold") throw raiseError;
          await checkedWrite(db.from("live_checkout_batches").update({ supports_increment: false, updated_at: new Date().toISOString() }).eq("id", candidate.id).eq("status", "open"));
          await log(session.id, "hold_raise_refused", { batchId: candidate.id, orderId: order.id, amountCents: q.totalCents, detail: { earlier_hold_cents: candidate.authorized_cents, fallback: "separate_hold" } });
          separateFallbackFrom = candidate.id;
          providerAttempted = false;
        }
        if (raised) {
          if (raised.status !== "requires_capture" || raised.amount_capturable !== plan.newTotalCents) throw new Error("The card hold could not be raised");
          await checkedWrite(db.from("live_checkout_batches").update({ authorized_cents: plan.newTotalCents, updated_at: new Date().toISOString() }).eq("id", candidate.id).eq("status", "open"));
          batchId = candidate.id; intentId = candidate.stripe_payment_intent_id; raisedHere = true;
        }
      }
      if (!raisedHere) {
        if (plan.action === "settle_then_authorize_new" && candidate) {
          await settleBatch(session, candidate, "authorization_aging");
        }
        await checkedWrite(db.from("live_checkout_items").update({ failure_message: RECONCILING }).eq("id", item.id));
        providerAttempted = true;
        const hold = await newHold(stripe, {
          amount: q.totalCents, applicationFee: thisFee, customer: card.stripe_customer_id, paymentMethod: card.stripe_payment_method_id, destination: seller.stripe_account_id, key: separateFallbackFrom ? `${key}:fallback` : key,
          metadata: { kind: SMART_CHECKOUT_KIND, session_id: session.id, first_order_id: order.id, buyer_id: p.userId, seller_id: order.seller_id, stream_id: order.stream_id },
        });
        const intent = hold.intent;
        if (intent.status === "requires_action" && intent.client_secret) {
          // The quoted amounts are kept so the hold can be recorded once the buyer has completed their bank's check on screen.
          await checkedWrite(db.from("live_checkout_items").update(itemFields).eq("id", item.id));
          await checkedWrite(db.from("orders").update(orderFields).eq("id", order.id).neq("payment_status", "paid"));
          await declined(session, item, order, "Your bank requires extra verification", { payment_intent: intent.id, requires_action: true });
          return { status: "requires_action", clientSecret: intent.client_secret, paymentIntentId: intent.id };
        }
        if (intent.status !== "requires_capture" || intent.amount_capturable !== q.totalCents) {
          const released = await stripe.paymentIntents.cancel(intent.id).catch(() => null);
          if (released?.status !== "canceled") throw new CheckoutPersistenceError(RECONCILING);
          providerAttempted = false;
          await declined(session, item, order, `Card hold ${intent.status}`, { payment_intent: intent.id });
          return { status: "failed", message: "Your card could not be authorized." };
        }
        const row = { session_id: session.id, stripe_payment_intent_id: intent.id, stripe_payment_method_id: card.stripe_payment_method_id, authorized_cents: q.totalCents, supports_increment: hold.supportsIncrement, capture_before: hold.captureBefore };
        const { data: made } = await db.from("live_checkout_batches").upsert(row, { onConflict: "stripe_payment_intent_id" }).select("id").maybeSingle();
        if (!made) {
          const cancelled = await stripe.paymentIntents.cancel(intent.id).catch(() => null);
          if (!cancelled || cancelled.status !== "canceled") throw new Error("The card hold could not be recorded and its release needs reconciliation. Do not retry yet.");
          providerAttempted = false;
          throw new Error("The card hold could not be recorded and was released. Please try again.");
        }
        batchId = made.id; intentId = intent.id;
      }
      await checkedWrite(db.from("orders").update({ payment_status: "authorized", stripe_payment_intent_id: intentId, ...orderFields }).eq("id", order.id));
      await checkedWrite(db.from("live_checkout_items").update({ state: "authorized", batch_id: batchId, ...itemFields, failure_message: null, updated_at: new Date().toISOString() }).eq("id", item.id));
      recordedIntentId = intentId;
      await log(session.id, raisedHere ? "hold_raised" : "hold_placed", { batchId, orderId: order.id, amountCents: q.totalCents, detail: { payment_intent: intentId, separate_from: separateFallbackFrom ?? (plan.action === "authorize_new" ? openBatches?.[0]?.id ?? null : null), fee_mode: q.feeSplitMode, fee_reason: q.feeReason } });
      await clearBlockIfResolved(session);
      return { status: "authorized", paymentIntentId: intentId };
    } catch (e: any) {
      if (recordedIntentId) return { status: "authorized", paymentIntentId: recordedIntentId };
      if (e instanceof CheckoutPersistenceError || (providerAttempted && !confirmedAuthorizationDecline(e))) {
        await log(session.id, "persistence_reconciliation_required", { orderId: order.id });
        return { status: "failed", message: RECONCILING };
      }
      const message: string = e?.raw?.message ?? e?.message ?? "Card hold failed";
      await declined(session, item, order, message, { code: e?.raw?.code ?? e?.code ?? null, decline_code: e?.raw?.decline_code ?? null });
      return { status: "failed", message };
    }
  }, () => ({ status: "failed", message: "Another payment step is still running. Try again in a moment." }));
}

/** After the buyer completed their bank's verification in the Fix Payment window: record the hold only if the provider confirms it. */
export async function confirmAuthenticatedHold(p: { orderId: string; userId: string; paymentIntentId: string }): Promise<WinResult> {
  const { data: order } = await db.from("orders").select("id,buyer_id,title,stream_id,payment_status,status,stripe_payment_intent_id").eq("id", p.orderId).maybeSingle();
  if (!order || order.buyer_id !== p.userId) return { status: "failed", message: "Order not found" };
  const { data: session } = await db.from("live_checkout_sessions").select("*").eq("stream_id", order.stream_id).eq("buyer_id", p.userId).maybeSingle();
  if (!session || session.status !== "open") return { status: "failed", message: "This show has ended." };
  return withClaim<WinResult>(session.id, async () => {
    const { data: item } = await db.from("live_checkout_items").select("*").eq("order_id", order.id).maybeSingle();
    if (!item || item.state !== "declined") return item?.state === "authorized" && order.stripe_payment_intent_id === p.paymentIntentId ? { status: "authorized", paymentIntentId: p.paymentIntentId } : { status: "failed", message: "Nothing to confirm." };
    const stripe = getStripe();
    const intent: any = await stripe.paymentIntents.retrieve(p.paymentIntentId, { expand: ["latest_charge"] });
    if (intent.metadata?.kind !== SMART_CHECKOUT_KIND || intent.metadata?.first_order_id !== order.id || intent.metadata?.buyer_id !== p.userId || intent.metadata?.session_id !== session.id) return { status: "failed", message: "This payment does not belong to that win." };
    if (intent.status !== "requires_capture") return { status: "failed", message: "Your bank has not confirmed the card yet." };
    const hold = readHold(intent);
    let batchId: string | null = null;
    try {
      await checkedWrite(db.from("live_checkout_items").update({ failure_message: RECONCILING }).eq("id", item.id));
      if (intent.amount_capturable !== item.total_cents) {
        const released = await stripe.paymentIntents.cancel(intent.id).catch(() => null);
        if (released?.status !== "canceled") return { status: "failed", message: RECONCILING };
        await checkedWrite(db.from("live_checkout_items").update({ failure_message: "Confirmed amount mismatch; hold released." }).eq("id", item.id));
        return { status: "failed", message: "The confirmed amount does not match this win; the hold was released." };
      }
      const made = await db.from("live_checkout_batches").upsert({ session_id: session.id, stripe_payment_intent_id: intent.id, stripe_payment_method_id: typeof intent.payment_method === "string" ? intent.payment_method : intent.payment_method?.id, authorized_cents: intent.amount_capturable, supports_increment: hold.supportsIncrement, capture_before: hold.captureBefore }, { onConflict: "stripe_payment_intent_id" }).select("id").maybeSingle();
      if (made.error || !made.data) return { status: "failed", message: RECONCILING };
      batchId = made.data.id;
      await checkedWrite(db.from("orders").update({ payment_status: "authorized", stripe_payment_intent_id: intent.id }).eq("id", order.id).neq("payment_status", "paid"));
      await checkedWrite(db.from("live_checkout_items").update({ state: "authorized", batch_id: batchId, failure_message: null, updated_at: new Date().toISOString() }).eq("id", item.id));
    } catch (e) {
      if (!(e instanceof CheckoutPersistenceError)) throw e;
      await log(session.id, "persistence_reconciliation_required", { orderId: order.id, batchId });
      return { status: "failed", message: RECONCILING };
    }
    await log(session.id, "hold_placed_after_bank_check", { batchId, orderId: order.id, amountCents: item.total_cents, detail: { payment_intent: intent.id } });
    await clearBlockIfResolved(session).catch(e => console.error("live checkout bid gate recheck unavailable", e));
    return { status: "authorized", paymentIntentId: intent.id };
  }, () => ({ status: "failed", message: "Another payment step is still running. Try again in a moment." }));
}

/** Releases a win that was never fully authorized: the order is cancelled unpaid and can be sold again. */
async function excludeItem(session: any, item: any, why: string) {
  const { data: order, error } = await db.from('orders').select('id,buyer_id,stripe_payment_intent_id,payment_status,status').eq('id', item.order_id).maybeSingle();
  if (error || !order) throw new CheckoutPersistenceError(RECONCILING);
  if (!['awaiting_payment','failed'].includes(order.payment_status ?? '') || ['cancelled','canceled','refunded'].includes(order.status)) return;
  // Never cancel an uncertain authorization. All configured payment accounts must give the all-clear first.
  const { unpaidWinProcessorCheck } = await import('./unpaidWinProviderCheck.server');
  const clear = await unpaidWinProcessorCheck()(order.buyer_id, order.id, order.stripe_payment_intent_id, Date.now());
  if (!clear.ok) throw new CheckoutPersistenceError(RECONCILING);
  const closed = await db.rpc('expire_unpaid_live_win', { _order_id: order.id, _provider_clear: true });
  if (closed.error || !closed.data?.ok) throw new CheckoutPersistenceError(RECONCILING);
  await checkedWrite(db.from('live_checkout_items').update({ state: 'excluded', updated_at: new Date().toISOString() }).eq('id', item.id).in('state',['pending','declined']));
  await log(session.id, 'win_released_unpaid', { orderId: item.order_id, detail: { why } });
}

/** Captures one hold for its fully authorized, still-valid items at their final amounts; the rest of the hold is released. */
export async function settleBatch(session: any, batch: any, why: string): Promise<"capturing" | "released" | "expired" | "skipped"> {
  if (batch.status !== "open" && batch.status !== "capturing") return "skipped";
  const stripe = getStripe();
  const { data: rows, error: rowsError } = await db.from("live_checkout_items").select("*").eq("batch_id", batch.id).eq("state", "authorized").order("created_at");
  if (rowsError || !rows) throw new CheckoutPersistenceError(RECONCILING);
  const { count: unresolved, error: unresolvedError } = await db.from("live_checkout_items").select("id", { count: "exact", head: true }).eq("session_id", session.id).eq("failure_message", RECONCILING);
  if (unresolvedError || unresolved === null || unresolved === undefined || unresolved > 0) throw new CheckoutPersistenceError(RECONCILING);
  const items: any[] = [];
  for (const it of (rows ?? []) as any[]) {
    const { data: o, error: orderReadError } = await db.from("orders").select("id,status,payment_status,shipping_amount,ship_address,ship_city,ship_state,ship_zip,ship_country").eq("id", it.order_id).maybeSingle();
    if (orderReadError || !o) throw new CheckoutPersistenceError(RECONCILING);
    if (o.status === "cancelled" || ["cancelled", "refunded"].includes(o.payment_status || "")) {
      await db.from("live_checkout_items").update({ state: "released", updated_at: new Date().toISOString() }).eq("id", it.id);
      await log(session.id, "item_released_cancelled", { batchId: batch.id, orderId: it.order_id, amountCents: it.total_cents });
    } else items.push({ ...it, order: o });
  }
  if (items.length === 0) {
    const gone = await stripe.paymentIntents.cancel(batch.stripe_payment_intent_id).catch(async () => stripe.paymentIntents.retrieve(batch.stripe_payment_intent_id));
    if (gone.status !== "canceled") return "skipped";
    await db.from("live_checkout_batches").update({ status: "released", captured_cents: 0, updated_at: new Date().toISOString() }).eq("id", batch.id);
    await log(session.id, "hold_released", { batchId: batch.id, amountCents: batch.authorized_cents, detail: { why } });
    await notify(session.buyer_id, HOLD_RELEASE_NOTICE, "/orders");
    return "released";
  }
  // Final amounts: shipping never above what was authorized (lower if the order's shipping was lowered), tax on the final
  // amounts, and card processing worked out once on the whole capture so the buyer gets the combined saving.
  const { data: buyer } = await db.from("profiles").select("address_country,address_state,address_zip,address_line1,address_city").eq("id", session.buyer_id).maybeSingle();
  const { quoteTax } = await import("./tax/taxProvider.server");
  const { taxAddress } = await import("./tax/taxAddress");
  const shipF: number[] = [], taxF: number[] = [];
  for (const it of items) {
    const ship = Math.min(it.shipping_cents, Math.round(Number(it.order.shipping_amount || 0) * 100));
    shipF.push(ship);
    taxF.push(ship === it.shipping_cents ? it.tax_cents : (await quoteTax({ itemCents: it.item_cents, shippingCents: ship, ...taxAddress(it.order, buyer), sellerId: session.seller_id, orderRef: String(it.order?.id ?? "smart-checkout") })).taxCents);
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const buyerPays = sum(items.map((i) => i.processing_cents)) > 0;
  const whole = calculateFees(sum(items.map((i) => i.item_cents)), {
    platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0, commissionCentsOverride: 0, extraChargeCents: sum(shipF) + sum(taxF.map((t, n) => Math.min(t, items[n].tax_cents))),
    feeSplitMode: buyerPays ? "buyer" : "seller_absorbed", ...(buyerPays ? { buyerProcessingCapRate: 0.03 } : {}),
  });
  const final = finalizeBatch(items.map((i) => ({ orderId: i.order_id, itemCents: i.item_cents, shippingCents: i.shipping_cents, taxCents: i.tax_cents, processingCents: i.processing_cents, sellerProcessingCents: i.seller_processing_cents })), { shippingCents: shipF, taxCents: taxF, buyerProcessingTotalCents: whole.buyerProcessingFee, sellerProcessingTotalCents: whole.sellerProcessingFee });
  if (final.captureCents > batch.authorized_cents) throw new Error("Final amount is above the hold; nothing captured");
  let applicationFee = 0;
  for (const [n, l] of final.lines.entries()) {
    const it = items[n];
    applicationFee += it.commission_cents + l.sellerProcessingCents + l.processingCents + l.shippingCents + l.taxCents;
    await checkedWrite(db.from("live_checkout_items").update({ final_shipping_cents: l.shippingCents, final_tax_cents: l.taxCents, final_processing_cents: l.processingCents, final_total_cents: l.totalCents, seller_processing_cents: l.sellerProcessingCents, updated_at: new Date().toISOString() }).eq("id", it.id));
    await checkedWrite(db.from("orders").update({
      // The order shows exactly what is charged: shipping is never raised above what the buyer authorized.
      amount: (it.item_cents + l.shippingCents) / 100, shipping_amount: l.shippingCents / 100,
      final_charged_total_cents: l.totalCents, buyer_processing_fee_cents: l.processingCents, seller_processing_fee_cents: l.sellerProcessingCents, tax_cents: l.taxCents,
      seller_payout_amount: Math.max(0, it.item_cents - it.commission_cents - l.sellerProcessingCents) / 100, fee_absorbed_by: l.processingCents > 0 ? "buyer" : "seller",
      tax_reconciliation_details: { smart_checkout_batch: batch.id, authorized_cents: it.total_cents, captured_cents: l.totalCents, item_cents: it.item_cents, shipping_cents: l.shippingCents, tax_cents: l.taxCents },
    }).eq("id", it.order_id).neq("payment_status", "paid"));
  }
  await checkedWrite(db.from("live_checkout_batches").update({ status: "capturing", capture_cents: final.captureCents, updated_at: new Date().toISOString() }).eq("id", batch.id).in("status", ["open", "capturing"]));
  try {
    await stripe.paymentIntents.capture(batch.stripe_payment_intent_id, { amount_to_capture: final.captureCents, application_fee_amount: Math.min(applicationFee, final.captureCents) }, { idempotencyKey: `lsc-capture:${batch.id}:${final.captureCents}` });
    await log(session.id, "capture_requested", { batchId: batch.id, amountCents: final.captureCents, detail: { released_cents: batch.authorized_cents - final.captureCents, why } });
    if (batch.authorized_cents > final.captureCents) await notify(session.buyer_id, HOLD_RELEASE_NOTICE, "/orders");
    return "capturing";
  } catch (e: any) {
    // The provider is asked what really happened; nothing is assumed either way.
    const now: any = await stripe.paymentIntents.retrieve(batch.stripe_payment_intent_id).catch(() => null);
    if (now?.status === "succeeded") return "capturing";
    if (now?.status === "canceled") { await holdGone(session, batch, "The card hold expired before it could be captured"); return "expired"; }
    console.error("live checkout capture uncertain", batch.id, e?.raw?.code ?? e?.message);
    await log(session.id, "capture_uncertain", { batchId: batch.id, amountCents: final.captureCents, detail: { message: String(e?.raw?.message ?? e?.message ?? "").slice(0, 200) } });
    return "capturing";
  }
}

/** A hold the bank or provider ended: its items are unpaid again, never marked paid. */
async function holdGone(session: any, batch: any, message: string) {
  const { data: changed } = await db.from("live_checkout_batches").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", batch.id).in("status", ["open", "capturing"]).select("id");
  if (!changed?.length) return;
  const { data: rows } = await db.from("live_checkout_items").select("*").eq("batch_id", batch.id).eq("state", "authorized");
  for (const it of (rows ?? []) as any[]) {
    const { data: o } = await db.from("orders").select("id,title,payment_failure_count,payment_status").eq("id", it.order_id).maybeSingle();
    if (o && o.payment_status !== "paid") await declined(session, { ...it, attempts: it.attempts ?? 0 }, o, message, { batch: batch.id });
  }
  await log(session.id, "hold_expired", { batchId: batch.id, amountCents: batch.authorized_cents, detail: { message } });
}

/** End of show for one buyer: unresolved wins are released, every open hold is captured for its authorized items. */
export async function settleSession(sessionId: string, why: string): Promise<{ captured: number; excluded: number } | { busy: true }> {
  return withClaim<{ captured: number; excluded: number } | { busy: true }>(sessionId, async () => {
    const { data: session, error: sessionError } = await db.from("live_checkout_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (sessionError) throw new CheckoutPersistenceError(RECONCILING);
    if (!session || session.status === "settled") return { captured: 0, excluded: 0 };
    await checkedWrite(db.from("live_checkout_sessions").update({ status: "settling" }).eq("id", sessionId).eq("status", "open"));
    const { data: loose, error: looseError } = await db.from("live_checkout_items").select("*").eq("session_id", sessionId).in("state", ["pending", "declined"]);
    if (looseError || !loose) throw new CheckoutPersistenceError(RECONCILING);
    if ((loose ?? []).some((it: any) => it.failure_message === RECONCILING)) throw new CheckoutPersistenceError(RECONCILING);
    for (const it of (loose ?? []) as any[]) await excludeItem(session, it, why);
    await db.from("live_bid_blocks").delete().eq("stream_id", session.stream_id).eq("user_id", session.buyer_id).eq("reason", "payment_failed");
    const { data: batches, error: batchesError } = await db.from("live_checkout_batches").select("*").eq("session_id", sessionId).in("status", ["open", "capturing"]).order("created_at");
    if (batchesError || !batches) throw new CheckoutPersistenceError(RECONCILING);
    let captured = 0;
    for (const b of (batches ?? []) as any[]) if ((await settleBatch(session, b, why)) === "capturing") captured++;
    await closeSessionIfDone(sessionId);
    return { captured, excluded: (loose ?? []).length };
  }, () => ({ busy: true }));
}
async function closeSessionIfDone(sessionId: string) {
  const { count, error } = await db.from("live_checkout_batches").select("id", { count: "exact", head: true }).eq("session_id", sessionId).in("status", ["open", "capturing"]);
  if (error || count === null || count === undefined) throw new CheckoutPersistenceError(RECONCILING);
  if (count === 0) await db.from("live_checkout_sessions").update({ status: "settled", settled_at: new Date().toISOString() }).eq("id", sessionId).eq("status", "settling");
}

/** Every buyer of one show (called when the host ends it, and again by the scheduled sweep, safely). */
export async function settleShow(streamId: string, why = "show_ended") {
  const { data: sessions } = await db.from("live_checkout_sessions").select("id").eq("stream_id", streamId).in("status", ["open", "settling"]);
  const out = [];
  for (const s of (sessions ?? []) as any[]) out.push({ session: s.id, ...(await settleSession(s.id, why)) });
  return out;
}

/** Scheduled sweep: ended shows, holds near their bank deadline (also covers abandoned or crashed shows), captures still unanswered. */
export async function sweepSmartCheckout(nowMs = Date.now()) {
  const { data: open } = await db.from("live_checkout_sessions").select("id,stream_id,status,buyer_id,seller_id").in("status", ["open", "settling"]).limit(500);
  let settled = 0, early = 0;
  for (const s of (open ?? []) as any[]) {
    const { data: stream } = await db.from("live_streams").select("status").eq("id", s.stream_id).maybeSingle();
    if (stream?.status === "ended" || s.status === "settling") { await settleSession(s.id, stream?.status === "ended" ? "show_ended" : "retry"); settled++; continue; }
    const { data: batches } = await db.from("live_checkout_batches").select("*").eq("session_id", s.id).eq("status", "open");
    for (const b of (batches ?? []) as any[]) {
      if (!mustSettleNow({ authorizedAtMs: Date.parse(b.created_at), captureBeforeMs: b.capture_before ? Date.parse(b.capture_before) : null }, nowMs)) continue;
      await withClaim(s.id, async () => { await settleBatch(s, b, "bank_deadline"); return true; }, () => false); early++;
    }
  }
  return { settled, early };
}

/** The provider's signed notice that a hold was captured: only now do its orders become paid, once. */
export async function applyCaptureNotice(pi: any, eventId: string): Promise<{ handled: boolean; duplicate?: boolean; refused?: string }> {
  if (pi?.metadata?.kind !== SMART_CHECKOUT_KIND) return { handled: false };
  const { data: batch } = await db.from("live_checkout_batches").select("*").eq("stripe_payment_intent_id", pi.id).maybeSingle();
  if (!batch) return { handled: true, refused: "unknown_hold" };
  if (batch.status === "captured") return { handled: true, duplicate: true };
  if (batch.capture_cents == null || !captureConfirmed(pi, batch.capture_cents)) { console.error("live checkout capture notice refused", pi.id, pi.amount_received, batch.capture_cents); return { handled: true, refused: "amount_mismatch" }; }
  const { data: session } = await db.from("live_checkout_sessions").select("*").eq("id", batch.session_id).maybeSingle();
  const { data: items } = await db.from("live_checkout_items").select("*").eq("batch_id", batch.id).in("state", ["authorized", "captured"]);
  const list = ((items ?? []) as any[]).filter((i) => i.final_total_cents != null);
  if (list.reduce((a, i) => a + i.final_total_cents, 0) !== batch.capture_cents) return { handled: true, refused: "items_do_not_add_up" };
  const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id ?? null;
  const ids = list.map((i) => i.order_id);
  // Every step below is safe to repeat; the hold is marked captured last, so an interrupted run is finished by the retry.
  const { error: paidErr } = await db.from("orders").update({ payment_status: "paid", paid_at: new Date().toISOString(), stripe_payment_intent_id: pi.id, stripe_charge_id: chargeId, tax_reconciliation_status: "matched" }).in("id", ids).eq("payment_status", "authorized");
  if (paidErr) throw new Error(`orders not settled: ${paidErr.message}`);
  // Shipping the buyer paid goes on the shipping ledger (one line per order; a repeat writes nothing twice).
  await (await import("./shippingLedger.server")).recordBuyerShippingPaid(db, ids, pi?.livemode === true ? "production" : "test", pi.id);
  for (const i of list) {
    if (i.commission_cents > 0) {
      const { error } = await db.rpc("log_platform_revenue", { _kind: "marketplace_commission", _amount_cents: i.commission_cents, _seller_id: session.seller_id, _buyer_id: session.buyer_id, _order_id: i.order_id, _stripe_pi: pi.id, _stripe_charge: chargeId, _stripe_event: `lsc:${batch.id}:commission:${i.order_id}`, _meta: { smart_checkout: true } });
      if (error) throw new Error(`commission not settled: ${error.message}`);
    }
    if (i.final_tax_cents > 0) {
      const { error } = await db.rpc("log_platform_revenue", { _kind: "sales_tax_collected", _amount_cents: i.final_tax_cents, _seller_id: session.seller_id, _buyer_id: session.buyer_id, _order_id: i.order_id, _stripe_pi: pi.id, _stripe_charge: chargeId, _stripe_event: `lsc:${batch.id}:tax:${i.order_id}`, _meta: { smart_checkout: true } });
      if (error) throw new Error(`tax not settled: ${error.message}`);
    }
  }
  const { error: itemStateError } = await db.from("live_checkout_items").update({ state: "captured", updated_at: new Date().toISOString() }).eq("batch_id", batch.id).eq("state", "authorized");
  if (itemStateError) throw new Error(`captured items not settled: ${itemStateError.message}`);
  const { data: moved } = await db.from("live_checkout_batches").update({ status: "captured", captured_cents: pi.amount_received, updated_at: new Date().toISOString() }).eq("id", batch.id).neq("status", "captured").select("id");
  if (moved?.length) {
    await log(batch.session_id, "captured", { batchId: batch.id, amountCents: pi.amount_received, detail: { event: eventId, orders: ids } });
    try { await (await import("./orderReceipts.server")).sendMarketplaceReceipts(ids); } catch (e) { console.error("live receipts failed", e); }
    await notify(session.buyer_id, `Your show purchase is paid: $${(pi.amount_received / 100).toFixed(2)} for ${ids.length} item${ids.length === 1 ? "" : "s"}. Your itemized receipt is in your orders.`, `/live/${session.stream_id}`);
  }
  await closeSessionIfDone(batch.session_id);
  return { handled: true, duplicate: !moved?.length };
}

/** The provider's signed notice that a hold ended without capture (expired, or released). */
export async function applyHoldCanceledNotice(pi: any): Promise<boolean> {
  if (pi?.metadata?.kind !== SMART_CHECKOUT_KIND) return false;
  const { data: batch } = await db.from("live_checkout_batches").select("*").eq("stripe_payment_intent_id", pi.id).maybeSingle();
  if (!batch || !["open", "capturing"].includes(batch.status)) return true;
  const { data: session } = await db.from("live_checkout_sessions").select("*").eq("id", batch.session_id).maybeSingle();
  await holdGone(session, batch, "Your card hold expired. Nothing was charged.");
  await closeSessionIfDone(batch.session_id);
  return true;
}

/** What the buyer sees: consent, each win with its state, each hold, and the running authorized balance. */
export async function buyerView(userId: string, streamId: string) {
  const on = await smartCheckoutOn();
  if (!on) return { on: false as const };
  const { data: session } = await db.from("live_checkout_sessions").select("id,status,consent_at,payment_method_row,card_funding").eq("stream_id", streamId).eq("buyer_id", userId).maybeSingle();
  const card = await cardRow(userId, session?.payment_method_row ?? null);
  const { data: settings } = await db.from("live_checkout_settings").select("increment_requestable").maybeSingle();
  if (!session) return { on: true as const, consented: false as const, card: card ? { brand: card.brand, last4: card.last4 } : null, consentText: SMART_CHECKOUT_CONSENT, separateHolds: settings?.increment_requestable === false };
  const [{ data: items }, { data: batches }] = await Promise.all([
    db.from("live_checkout_items").select("order_id,title,state,item_cents,shipping_cents,tax_cents,processing_cents,total_cents,final_shipping_cents,final_tax_cents,final_processing_cents,final_total_cents,failure_message,batch_id").eq("session_id", session.id).order("created_at"),
    db.from("live_checkout_batches").select("id,status,authorized_cents,capture_cents,captured_cents,supports_increment,capture_before").eq("session_id", session.id).order("created_at"),
  ]);
  const live = ((items ?? []) as any[]).filter((i) => i.state === "authorized");
  return {
    on: true as const, consented: true as const, status: session.status as string, card: card ? { brand: card.brand, last4: card.last4 } : null, separateHolds: settings?.increment_requestable === false,
    items: (items ?? []) as any[], holds: (batches ?? []) as any[],
    balance: { items: live.length, bidsCents: live.reduce((a, i) => a + i.item_cents, 0), shippingCents: live.reduce((a, i) => a + i.shipping_cents, 0), taxCents: live.reduce((a, i) => a + i.tax_cents, 0), processingCents: live.reduce((a, i) => a + i.processing_cents, 0), totalCents: live.reduce((a, i) => a + i.total_cents, 0) },
    needsFix: ((items ?? []) as any[]).filter((i) => i.state === "declined").map((i) => ({ orderId: i.order_id, title: i.title, message: i.failure_message })),
    releaseNotice: HOLD_RELEASE_NOTICE,
    // One itemized receipt for the whole show, adding up to what was captured; several card charges are said plainly.
    receipt: (() => {
      const paid = ((items ?? []) as any[]).filter((i) => i.state === "captured" && i.final_total_cents != null);
      const charges = ((batches ?? []) as any[]).filter((b) => b.status === "captured").map((b) => b.captured_cents as number);
      if (!paid.length) return null;
      const sum = (k: string) => paid.reduce((a, i) => a + (i[k] ?? 0), 0);
      const totalCents = sum("final_total_cents");
      return {
        lines: paid.map((i) => ({ title: i.title as string, cents: i.item_cents as number })),
        shippingCents: sum("final_shipping_cents"), taxCents: sum("final_tax_cents"), processingCents: sum("final_processing_cents"),
        totalCents, charges, addsUp: charges.reduce((a, c) => a + c, 0) === totalCents,
      };
    })(),
  };
}

/** The host's private view: who has a payment that needs attention. Never shown in chat or to other viewers. */
export async function hostView(userId: string, streamId: string) {
  const { data: stream } = await db.from("live_streams").select("seller_id").eq("id", streamId).maybeSingle();
  if (!stream || stream.seller_id !== userId) throw new Error("Hosts only.");
  const { data: sessions } = await db.from("live_checkout_sessions").select("id,buyer_id,status").eq("stream_id", streamId);
  const ids = ((sessions ?? []) as any[]).map((s) => s.id);
  if (!ids.length) return { buyers: [] };
  const [{ data: items }, { data: names }] = await Promise.all([
    db.from("live_checkout_items").select("session_id,state,item_cents,title").in("session_id", ids),
    db.from("profiles").select("id,username").in("id", ((sessions ?? []) as any[]).map((s) => s.buyer_id)),
  ]);
  const name = new Map(((names ?? []) as any[]).map((n) => [n.id, n.username]));
  return { buyers: ((sessions ?? []) as any[]).map((s) => {
    const mine = ((items ?? []) as any[]).filter((i) => i.session_id === s.id);
    const n = (st: string[]) => mine.filter((i) => st.includes(i.state)).length;
    return { username: name.get(s.buyer_id) ?? "member", status: s.status, authorized: n(["authorized"]), paid: n(["captured"]), needsAttention: n(["declined"]), released: n(["excluded", "released"]), waiting: mine.filter((i) => i.state === "declined").map((i) => i.title) };
  }) };
}
