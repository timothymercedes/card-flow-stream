/**
 * Offer System v2 — binding purchase commitments backed by Stripe pre-auth.
 *
 *  createOffer  → buyer: validates saved card, creates manual-capture PI (pre-auth), inserts queue_offers row
 *  cancelOffer  → buyer: only while status='pending', auth still live, not expired
 *  acceptOffer  → seller: captures PI, creates order, marks queue item sold, declines siblings
 *  declineOffer → seller: cancels PI, marks declined
 *  expireOffers → cron: releases authorizations on expired offers
 *
 * Stripe access via getStripe() (project uses STRIPE_SECRET_KEY directly).
 * Anti-abuse events logged to offer_abuse_events for admin review.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkOfferCaptureSettled } from "@/lib/offerSettlement";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifyBuyerPayment, verifyOfferIntent } from "./stripeOwnership";

const OFFER_TTL_HOURS = 24;
const ALLOWED_TTL_HOURS = [1, 2, 6, 12, 24] as const;

// Anti-abuse limits — soft caps to deter inventory lockup / spam
const MAX_ACTIVE_OFFERS_PER_BUYER = 10;
const MAX_PENDING_OFFER_VALUE_USD = 10_000;
const PER_ITEM_COOLDOWN_SECONDS = 60;

async function getAdminClient() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** For paths that authorize or capture buyer money. Releasing an authorization never uses this. */
async function getStripeClientForCharge(sellerId: string) {
  const { assertSellerSalesOpenHere } = await import("./sellerSalesGate.server");
  assertSellerSalesOpenHere();
  // Payout control: once released, only a seller whose account pays out on PullBid Live's request can take the sale.
  const { assertSellerPayoutControlled } = await import("./payoutControl.server");
  await assertSellerPayoutControlled(sellerId);
  return getStripeClient();
}

async function getStripeClient() {
  // getStripe() decides: the real key only on the published site; the test account only where the records are
  // isolated; and it refuses in the main preview, which shares the app's records.
  const { getStripe } = await import("@/lib/paymentClients.server");
  return getStripe();
}

async function logAbuse(
  userId: string,
  event_type: "unpaid_offer" | "cancel" | "auth_failed" | "spam" | "capture_failed" | "expired",
  queue_item_id?: string | null,
  offer_id?: string | null,
  metadata: Record<string, any> = {},
) {
  try {
    await (await getAdminClient()).from("offer_abuse_events" as any).insert({
      user_id: userId,
      event_type,
      queue_item_id: queue_item_id ?? null,
      offer_id: offer_id ?? null,
      metadata,
    });
  } catch (e) {
    console.error("logAbuse failed", e);
  }
}

async function isOfferSuspended(userId: string): Promise<boolean> {
  const { data } = await (await getAdminClient())
    .from("buyer_restrictions")
    .select("id, expires_at, active")
    .eq("user_id", userId)
    .eq("kind", "offers_suspended")
    .eq("active", true)
    .maybeSingle();
  if (!data) return false;
  if (data.expires_at && new Date(data.expires_at) < new Date()) return false;
  return true;
}

export const createOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      queueItemId: z.string().uuid(),
      amount: z.number().positive().max(1_000_000),
      expiresInHours: z.number().int().refine(
        (v) => (ALLOWED_TTL_HOURS as readonly number[]).includes(v),
        { message: "Expiration must be 1, 2, 6, 12, or 24 hours" },
      ).optional(),
      acceptedPolicyVersion: z.string().optional(),
      expectedTotalCents: z.number().int().positive().optional(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    if (await isOfferSuspended(userId)) {
      throw new Error("Your offer privileges are currently suspended. Contact support.");
    }

    // Queue item check
    const { data: item } = await supabase
      .from("auction_queue")
      .select("id, host_id, sold_to, min_offer, title, image_url, stream_id")
      .eq("id", data.queueItemId)
      .maybeSingle();
    if (!item) throw new Error("Item not found");
    if ((item as any).sold_to) throw new Error("Item already sold");
    if (item.host_id === userId) throw new Error("You can't offer on your own item");

    const min = Number((item as any).min_offer || 0);
    if (min > 0 && data.amount < min) throw new Error(`Minimum offer is $${min}`);

    // Anti-abuse: check existing active offers from this buyer
    const { data: activeOffers } = await (await getAdminClient())
      .from("queue_offers" as any)
      .select("id, amount, queue_item_id, created_at")
      .eq("buyer_id", userId)
      .eq("status", "pending")
      .eq("payment_status", "authorized");

    const active = (activeOffers || []) as any[];
    if (active.length >= MAX_ACTIVE_OFFERS_PER_BUYER) {
      throw new Error(`You have ${active.length} active offers. Cancel or wait for some to resolve before submitting more (max ${MAX_ACTIVE_OFFERS_PER_BUYER}).`);
    }
    const totalPending = active.reduce((s, o) => s + Number(o.amount || 0), 0);
    if (totalPending + data.amount > MAX_PENDING_OFFER_VALUE_USD) {
      throw new Error(`Total pending offer value would exceed $${MAX_PENDING_OFFER_VALUE_USD.toLocaleString()}. Cancel existing offers or wait.`);
    }
    // Per-item cooldown: prevent rapid-fire offers on the same item
    const recentForItem = active.find((o) =>
      o.queue_item_id === data.queueItemId &&
      (Date.now() - new Date(o.created_at).getTime()) < PER_ITEM_COOLDOWN_SECONDS * 1000,
    );
    if (recentForItem) {
      throw new Error(`You already have a pending offer on this item. Cancel it first to submit a new one.`);
    }

    // Saved payment method
    const { data: pm } = await supabase
      .from("buyer_payment_methods" as any)
      .select("stripe_customer_id, stripe_payment_method_id")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!pm) {
      await logAbuse(userId, "unpaid_offer", data.queueItemId);
      throw new Error("Add a payment method before submitting an offer.");
    }

    const amountCents = Math.round(data.amount * 100);
    const { data: buyer } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", userId)
      .maybeSingle();

    // Stripe pre-authorization (manual capture)
    const stripe = await getStripeClientForCharge(item.host_id);
    await verifyBuyerPayment(stripe, (pm as any).stripe_customer_id, (pm as any).stripe_payment_method_id, userId);
    const { quoteOfferForBuyer, liveQuoteMetadata, offerSellerRouting, offerApplicationFeeCents } = await import("@/lib/liveOfferPayment.server");
    const routing = await offerSellerRouting(await getAdminClient(), item.host_id);
    const quote = await quoteOfferForBuyer(await getAdminClient(), stripe, {
      buyerId: userId, sellerId: item.host_id, streamId: (item as any).stream_id, itemCents: amountCents,
      paymentMethodId: (pm as any).stripe_payment_method_id, expectedTotalCents: data.expectedTotalCents, orderRef: `live-offer:${(item as any).id}`,
    });
    let piId: string;
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: quote.totalCents,
          currency: "usd",
          customer: (pm as any).stripe_customer_id,
          payment_method: (pm as any).stripe_payment_method_id,
          capture_method: "manual",
          confirm: true,
          off_session: true,
          description: `Offer on "${(item as any).title}"`,
          // Routed to the seller like an auction win; the exact selling fee is set when the offer is accepted.
          ...routing, application_fee_amount: offerApplicationFeeCents(liveQuoteMetadata(quote), quote.totalCents, null),
          metadata: {
            kind: "queue_offer",
            queue_item_id: data.queueItemId,
            buyer_id: userId,
            seller_id: item.host_id,
            ...liveQuoteMetadata(quote),
          },
        },
        { idempotencyKey: `offer:create:r:${userId}:${data.queueItemId}:${amountCents}:${quote.totalCents}` },
      );
      if (pi.status !== "requires_capture") {
        // requires_action (3DS) etc — treat as failed for now
        await stripe.paymentIntents.cancel(pi.id).catch(() => {});
        await logAbuse(userId, "auth_failed", data.queueItemId, null, { pi_status: pi.status });
        throw new Error("Card could not be authorized. Try a different card.");
      }
      piId = pi.id;
    } catch (e: any) {
      await logAbuse(userId, "auth_failed", data.queueItemId, null, { error: e?.message });
      throw new Error(e?.message || "Payment authorization failed");
    }

    const { data: inserted, error } = await (await getAdminClient())
      .from("queue_offers" as any)
      .insert({
        queue_item_id: data.queueItemId,
        buyer_id: userId,
        buyer_username: (buyer as any)?.username || null,
        amount: data.amount,
        payment_intent_id: piId,
        payment_status: "authorized",
        auth_amount_cents: quote.totalCents,
        stripe_customer_id: (pm as any).stripe_customer_id,
        stripe_payment_method_id: (pm as any).stripe_payment_method_id,
        expires_at: new Date(Date.now() + (data.expiresInHours ?? OFFER_TTL_HOURS) * 3600 * 1000).toISOString(),
      })
      .select("id, expires_at")
      .single();
    if (error) {
      await (await getStripeClient()).paymentIntents.cancel(piId).catch(() => {});
      throw new Error(error.message);
    }

    return { ok: true, totalCents: quote.totalCents, offerId: (inserted as any).id, expiresAt: (inserted as any).expires_at };
  });

export const cancelOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(host_id)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.buyer_id !== userId) throw new Error("Not your offer");
    // Buyer may cancel any time before seller acceptance (pending OR countered)
    if (o.status !== "pending" && o.status !== "countered") throw new Error("Offer is no longer cancellable");
    if (o.payment_status !== "authorized") throw new Error("Payment is no longer cancellable (already captured or released)");
    if (o.expires_at && new Date(o.expires_at) < new Date()) throw new Error("Offer already expired");

    if (o.payment_intent_id) {
      const stripe = await getStripeClient();
      await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
      try {
        await stripe.paymentIntents.cancel(o.payment_intent_id);
      } catch (e: any) {
        // If already cancelled, continue; otherwise surface
        if (!/already/i.test(e?.message || "")) throw new Error(e?.message || "Failed to release authorization");
      }
    }

    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "cancelled",
        payment_status: "released",
        cancelled_at: new Date().toISOString(),
        cancel_reason: "buyer_cancelled",
      })
      .eq("id", data.offerId);

    await logAbuse(userId, "cancel", o.queue_item_id, o.id);
    return { ok: true };
  });

/** Creates the unpaid, payment-bound order for an accepted offer. */
async function createPendingOfferOrder(p: {
  buyerId: string; sellerId: string; title: string; amount: number; imageUrl: string | null;
  streamId: string | null; shipName: string; paymentIntentId: string | null; expectedTotalCents: number;
}): Promise<string> {
  const { data: order, error } = await (await getAdminClient())
    .from("orders")
    .insert({
      buyer_id: p.buyerId,
      seller_id: p.sellerId,
      title: p.title,
      amount: p.amount,
      quantity: 1,
      item_image_url: p.imageUrl,
      stream_id: p.streamId,
      payment_status: "awaiting_payment",
      status: "pending",
      stripe_payment_intent_id: p.paymentIntentId,
      tax_reconciliation_status: "pending",
      tax_reconciliation_details: { payment_intent_total_cents: p.expectedTotalCents },
      ship_address: "",
      ship_city: "",
      ship_zip: "",
      ship_name: p.shipName,
      ship_country: "US",
    } as any)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return (order as any).id as string;
}

/** Holds the item for this order; the paid-order trigger turns the hold into a sale. */
async function holdQueueItemForOrder(queueItemId: string, buyerId: string, orderId: string) {
  const nowIso = new Date().toISOString();
  const { data, error } = await (await getAdminClient())
    .from("auction_queue")
    .update({
      reserved_by: buyerId,
      reserved_order_id: orderId,
      reserved_until: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    } as any)
    .eq("id", queueItemId)
    .is("sold_to", null)
    .or(`reserved_by.is.null,reserved_until.lt.${nowIso}`)
    .select("id");
  if (error || !data || data.length === 0) {
    await failPendingOfferOrder(orderId);
    throw new Error("Item is already sold or on hold for another buyer");
  }
}

/** Marks an unpaid offer order failed, which releases its item hold. */
async function failPendingOfferOrder(orderId: string) {
  await (await getAdminClient())
    .from("orders")
    .update({ payment_status: "failed" } as any)
    .eq("id", orderId)
    .neq("payment_status", "paid");
}

export const acceptOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(id, host_id, sold_to, title, image_url, stream_id)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    const aq = o.auction_queue;
    if (aq.host_id !== userId) throw new Error("Only the host can accept offers");
    if (aq.sold_to) throw new Error("Item already sold");
    // Seller can accept either a fresh pending offer, OR a buyer counter-back
    // (status='countered' with turn='seller'). In both cases o.amount reflects
    // the buyer's currently-authorized commitment.
    const acceptable = (o.status === "pending") || (o.status === "countered" && o.turn === "seller");
    if (!acceptable) throw new Error("Offer is no longer pending");
    if (o.payment_status !== "authorized") throw new Error("Offer payment is not authorized");
    if (o.expires_at && new Date(o.expires_at) < new Date()) throw new Error("Offer has expired");

    const stripe = await getStripeClientForCharge(aq.host_id);
    await verifyOfferIntent(stripe, o, aq.host_id);
    const authorized = await stripe.paymentIntents.retrieve(o.payment_intent_id);

    // Buyer profile for ship_name fallback
    const { data: buyer } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", o.buyer_id)
      .maybeSingle();

    // The order starts unpaid and bound to this payment; only the signed
    // payment notification marks it paid (and the item sold via its hold).
    const orderId = await createPendingOfferOrder({
      buyerId: o.buyer_id, sellerId: aq.host_id, title: aq.title, amount: o.amount,
      imageUrl: aq.image_url, streamId: aq.stream_id, shipName: (buyer as any)?.username || "",
      paymentIntentId: o.payment_intent_id, expectedTotalCents: authorized.amount,
    });
    await holdQueueItemForOrder(aq.id, o.buyer_id, orderId);
    // The order records exactly what the buyer authorized (item, shipping, tax, processing); nothing is recomputed here.
    const { orderFieldsFromQuoteMetadata } = await import("@/lib/liveOfferPayment.server");
    const quoted = orderFieldsFromQuoteMetadata(authorized.metadata as any, authorized.amount, 0);
    if (quoted) await (await getAdminClient()).from("orders").update(quoted as any).eq("id", orderId);
    await stripe.paymentIntents.update(o.payment_intent_id, {
      metadata: { ...(authorized.metadata || {}), order_id: orderId, offer_id: o.id, buyer_id: o.buyer_id },
    });

    // Selling fee first (as an auction win does); the capture then credits the seller the exact amount.
    const itemCents = Math.round(Number(o.amount) * 100);
    const { offerApplicationFeeCents } = await import("@/lib/liveOfferPayment.server");
    let commissionCents = 0;
    let captured: any;
    try {
      // A hold made before seller routing existed cannot credit the seller; it is released, never captured.
      if (!(authorized as any).transfer_data?.destination) throw new Error("This offer was held before seller routing; ask the buyer to send it again.");
      const { allocateOrderCommissions } = await import("@/lib/feePolicy.server");
      commissionCents = (await allocateOrderCommissions(await getAdminClient(), aq.host_id, [{ id: orderId, itemCents }], true)).get(orderId) ?? 0;
      captured = await stripe.paymentIntents.capture(o.payment_intent_id, { application_fee_amount: offerApplicationFeeCents(authorized.metadata as any, authorized.amount, commissionCents) }, {
        idempotencyKey: `offer:capture:r:${o.id}`,
      });
    } catch (e: any) {
      await failPendingOfferOrder(orderId);
      // Nothing was taken: release the buyer's hold rather than leave it standing on a voided offer.
      await stripe.paymentIntents.cancel(o.payment_intent_id).catch(() => {});
      await (await getAdminClient())
        .from("queue_offers" as any)
        .update({
          status: "voided",
          payment_status: "failed",
          voided_at: new Date().toISOString(),
          cancel_reason: `capture_failed: ${e?.message || "unknown"}`,
        })
        .eq("id", o.id);
      await logAbuse(o.buyer_id, "capture_failed", aq.id, o.id, { error: e?.message });
      throw new Error(`Payment capture failed — offer voided. ${e?.message || ""}`);
    }

    const settled = checkOfferCaptureSettled(captured, o);
    if (!settled.ok) {
      await logAbuse(o.buyer_id, "capture_failed", aq.id, o.id, { reason: settled.reason });
      throw new Error("Payment has not settled yet. The order will confirm once payment is verified.");
    }

    await (await getAdminClient())
      .from("orders")
      .update({
        commission_amount: commissionCents / 100,
        seller_payout_amount: Math.max(0, itemCents - commissionCents - (quoted?.seller_processing_fee_cents ?? 0)) / 100,
      } as any)
      .eq("id", orderId);
    const order = { id: orderId };

    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "accepted",
        payment_status: "captured",
        accepted_at: new Date().toISOString(),
        captured_at: new Date().toISOString(),
        order_id: orderId,
      })
      .eq("id", o.id);

    // Decline sibling active offers (pending OR countered) — release their authorizations
    const { data: siblings } = await (await getAdminClient())
      .from("queue_offers" as any)
      .select("*")
      .eq("queue_item_id", aq.id)
      .in("status", ["pending", "countered"])
      .neq("id", o.id);
    for (const s of (siblings || []) as any[]) {
      if (s.payment_intent_id) {
        await verifyOfferIntent(stripe, s, aq.host_id);
        await stripe.paymentIntents.cancel(s.payment_intent_id).catch(() => {});
      }
      await (await getAdminClient())
        .from("queue_offers" as any)
        .update({
          status: "declined",
          payment_status: "released",
          cancelled_at: new Date().toISOString(),
          cancel_reason: "outbid_sibling_accepted",
        })
        .eq("id", s.id);
    }

    return { ok: true, orderId: (order as any).id };
  });

export const declineOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(host_id)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.auction_queue.host_id !== userId) throw new Error("Only the host can decline offers");
    if (o.status !== "pending" && o.status !== "countered") throw new Error("Offer is no longer pending");

    if (o.payment_intent_id && o.payment_status === "authorized") {
      const stripe = await getStripeClient();
      await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
      await stripe.paymentIntents.cancel(o.payment_intent_id);
    }

    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "declined",
        payment_status: "released",
        cancelled_at: new Date().toISOString(),
        cancel_reason: "seller_declined",
      })
      .eq("id", o.id);
    return { ok: true };
  });

/** Cron-only: expire stale authorizations. No auth middleware — called from server route with shared check. */
export async function expireOffersInternal(): Promise<{ expired: number }> {
  const { data: stale } = await (await getAdminClient())
    .from("queue_offers" as any)
    .select("*, auction_queue!inner(host_id)")
    .in("status", ["pending", "countered"])
    .eq("payment_status", "authorized")
    .lt("expires_at", new Date().toISOString())
    .limit(200);
  const rows = (stale || []) as any[];
  const stripe = await getStripeClient();
  let count = 0;
  for (const o of rows) {
    if (o.payment_intent_id) {
      try {
        await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
        await stripe.paymentIntents.cancel(o.payment_intent_id);
      } catch { continue; } // Preserve unverifiable rows; never cancel a foreign intent.
    }
    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "expired",
        payment_status: "released",
        cancelled_at: new Date().toISOString(),
        cancel_reason: "auto_expired",
      })
      .eq("id", o.id);
    await logAbuse(o.buyer_id, "expired", o.queue_item_id, o.id);
    count++;
  }
  return { expired: count };
}

// ─── Counter-offer flow ────────────────────────────────────────────────────────
// All actions reset expires_at using one of the ALLOWED_TTL_HOURS windows.
// Each side's PI is always authorized at o.amount, the buyer's standing commitment.
// counter_amount is set when one side has proposed a new price awaiting the other.

const TtlInput = z.object({
  offerId: z.string().uuid(),
  expiresInHours: z.number().int().refine(
    (v) => (ALLOWED_TTL_HOURS as readonly number[]).includes(v),
    { message: "Expiration must be 1, 2, 6, 12, or 24 hours" },
  ).optional(),
});

/** Seller proposes a counter price. PI stays authed at o.amount; counter_amount stored separately. */
export const sellerCounterOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    TtlInput.extend({ counterAmount: z.number().positive().max(1_000_000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(host_id, sold_to)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.auction_queue.host_id !== userId) throw new Error("Only the seller can counter");
    if (o.auction_queue.sold_to) throw new Error("Item already sold");
    // Seller may counter when it's their turn: a fresh pending offer (buyer just submitted),
    // or a buyer counter-back (status='countered', turn='seller').
    const sellersTurn = (o.status === "pending") || (o.status === "countered" && o.turn === "seller");
    if (!sellersTurn) throw new Error("It's not your turn to counter");
    if (o.payment_status !== "authorized") throw new Error("Buyer payment is no longer authorized");
    if (o.expires_at && new Date(o.expires_at) < new Date()) throw new Error("Offer has expired");

    const hours = data.expiresInHours ?? OFFER_TTL_HOURS;
    const newExpires = new Date(Date.now() + hours * 3600 * 1000).toISOString();

    const { error } = await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "countered",
        counter_amount: data.counterAmount,
        turn: "buyer",
        last_action_by: "seller",
        last_action_at: new Date().toISOString(),
        expires_at: newExpires,
      })
      .eq("id", o.id);
    if (error) throw new Error(error.message);

    return { ok: true, counterAmount: data.counterAmount, expiresAt: newExpires };
  });

/** Buyer accepts the seller's counter price. Re-auth + capture at counter_amount. */
export const buyerAcceptCounter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid(), expectedTotalCents: z.number().int().positive().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(id, host_id, sold_to, title, image_url, stream_id)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.buyer_id !== userId) throw new Error("Not your offer");
    if (o.status !== "countered" || o.turn !== "buyer") throw new Error("No counter awaiting your acceptance");
    if (o.auction_queue.sold_to) throw new Error("Item already sold");
    if (!o.counter_amount) throw new Error("Counter amount missing");
    if (o.expires_at && new Date(o.expires_at) < new Date()) throw new Error("Counter has expired");

    const stripe = await getStripeClientForCharge(o.auction_queue.host_id);
    await verifyBuyerPayment(stripe, o.stripe_customer_id, o.stripe_payment_method_id, userId);
    const counterCents = Math.round(Number(o.counter_amount) * 100);
    // A counteroffer is a different price: the buyer authorizes its complete total afresh; the earlier hold is never raised.
    const { quoteOfferForBuyer, liveQuoteMetadata, orderFieldsFromQuoteMetadata, offerSellerRouting, offerApplicationFeeCents } = await import("@/lib/liveOfferPayment.server");
    const routing = await offerSellerRouting(await getAdminClient(), o.auction_queue.host_id);
    const quote = await quoteOfferForBuyer(await getAdminClient(), stripe, {
      buyerId: userId, sellerId: o.auction_queue.host_id, streamId: o.auction_queue.stream_id, itemCents: counterCents,
      paymentMethodId: o.stripe_payment_method_id, expectedTotalCents: data.expectedTotalCents, orderRef: `live-offer:${o.id}`,
    });
    const quoteMd = liveQuoteMetadata(quote);

    // Buyer profile for ship_name fallback
    const { data: buyer } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", o.buyer_id)
      .maybeSingle();

    // Unpaid order + item hold first; the signed payment notification settles both.
    const orderId = await createPendingOfferOrder({
      buyerId: o.buyer_id, sellerId: o.auction_queue.host_id, title: o.auction_queue.title,
      amount: o.counter_amount, imageUrl: o.auction_queue.image_url, streamId: o.auction_queue.stream_id,
      shipName: (buyer as any)?.username || "", paymentIntentId: null, expectedTotalCents: quote.totalCents,
    });
    { const f = orderFieldsFromQuoteMetadata(quoteMd, quote.totalCents, 0); if (f) await (await getAdminClient()).from("orders").update(f as any).eq("id", orderId); }
    try {
      await holdQueueItemForOrder(o.auction_queue.id, o.buyer_id, orderId);
    } catch (e) {
      await failPendingOfferOrder(orderId);
      throw e;
    }

    // Charge the counter total first; the earlier hold is released only once the new payment exists,
    // so a failed payment leaves the buyer's standing offer and hold exactly as they were.
    if (o.payment_intent_id) await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
    // Selling fee first (as an auction win does), so the payment itself credits the seller the exact amount.
    let counterCommissionCents: number;
    try {
      const { allocateOrderCommissions } = await import("@/lib/feePolicy.server");
      counterCommissionCents = (await allocateOrderCommissions(await getAdminClient(), o.auction_queue.host_id, [{ id: orderId, itemCents: counterCents }], true)).get(orderId) ?? 0;
    } catch (e) {
      await failPendingOfferOrder(orderId);
      throw e;
    }
    let newPiId: string;
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: quote.totalCents,
          currency: "usd",
          customer: o.stripe_customer_id,
          payment_method: o.stripe_payment_method_id,
          ...routing, application_fee_amount: offerApplicationFeeCents(quoteMd, quote.totalCents, counterCommissionCents),
          capture_method: "automatic",
          confirm: true,
          off_session: true,
          description: `Counter accepted on "${o.auction_queue.title}"`,
          metadata: {
            kind: "queue_offer_counter_accept",
            queue_item_id: o.queue_item_id,
            offer_id: o.id,
            order_id: orderId,
            buyer_id: o.buyer_id,
            seller_id: o.auction_queue.host_id,
            ...quoteMd,
          },
        },
        { idempotencyKey: `offer:counter_accept:r:${o.id}:${counterCents}:${quote.totalCents}` },
      );
      await (await getAdminClient()).from("orders")
        .update({ stripe_payment_intent_id: pi.id } as any).eq("id", orderId);
      if (pi.status !== "succeeded" && pi.status !== "processing") {
        await stripe.paymentIntents.cancel(pi.id).catch(() => {});
        await failPendingOfferOrder(orderId);
        await logAbuse(userId, "capture_failed", o.queue_item_id, o.id, { pi_status: pi.status });
        throw new Error("Could not capture counter payment. Try a different card.");
      }
      newPiId = pi.id;
    } catch (e: any) {
      await failPendingOfferOrder(orderId);
      await logAbuse(userId, "capture_failed", o.queue_item_id, o.id, { error: e?.message });
      throw new Error(e?.message || "Counter payment failed");
    }
    if (o.payment_intent_id) await stripe.paymentIntents.cancel(o.payment_intent_id).catch(() => {});
    await (await getAdminClient()).from("orders").update({
      commission_amount: counterCommissionCents / 100,
      seller_payout_amount: Math.max(0, counterCents - counterCommissionCents - quote.sellerProcessingFeeCents) / 100,
    } as any).eq("id", orderId);
    const order = { id: orderId };

    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "accepted",
        payment_status: "captured",
        amount: o.counter_amount,
        auth_amount_cents: quote.totalCents,
        payment_intent_id: newPiId,
        accepted_at: new Date().toISOString(),
        captured_at: new Date().toISOString(),
        last_action_by: "buyer",
        last_action_at: new Date().toISOString(),
        order_id: orderId,
      })
      .eq("id", o.id);

    // Decline sibling active offers
    const { data: siblings } = await (await getAdminClient())
      .from("queue_offers" as any)
      .select("*")
      .eq("queue_item_id", o.auction_queue.id)
      .in("status", ["pending", "countered"])
      .neq("id", o.id);
    for (const s of (siblings || []) as any[]) {
      if (s.payment_intent_id) {
        await verifyOfferIntent(stripe, s, o.auction_queue.host_id);
        await stripe.paymentIntents.cancel(s.payment_intent_id).catch(() => {});
      }
      await (await getAdminClient())
        .from("queue_offers" as any)
        .update({
          status: "declined",
          payment_status: "released",
          cancelled_at: new Date().toISOString(),
          cancel_reason: "outbid_sibling_accepted",
        })
        .eq("id", s.id);
    }

    return { ok: true, orderId: (order as any).id };
  });

/** Buyer declines the seller's counter. Releases authorization. */
export const buyerDeclineCounter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ offerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(host_id)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.buyer_id !== userId) throw new Error("Not your offer");
    if (o.status !== "countered" || o.turn !== "buyer") throw new Error("No counter awaiting your response");

    if (o.payment_intent_id && o.payment_status === "authorized") {
      const stripe = await getStripeClient();
      await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
      await stripe.paymentIntents.cancel(o.payment_intent_id);
    }
    await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "declined",
        payment_status: "released",
        cancelled_at: new Date().toISOString(),
        cancel_reason: "buyer_declined_counter",
        last_action_by: "buyer",
        last_action_at: new Date().toISOString(),
      })
      .eq("id", o.id);
    return { ok: true };
  });

/** Buyer counters back at a new price. Re-auth at newAmount, hand turn to seller. */
export const buyerCounterBack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    TtlInput.extend({ newAmount: z.number().positive().max(1_000_000), expectedTotalCents: z.number().int().positive().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: offer } = await supabase
      .from("queue_offers" as any)
      .select("*, auction_queue!inner(id, host_id, sold_to, title, min_offer)")
      .eq("id", data.offerId)
      .maybeSingle();
    if (!offer) throw new Error("Offer not found");
    const o = offer as any;
    if (o.buyer_id !== userId) throw new Error("Not your offer");
    if (o.status !== "countered" || o.turn !== "buyer") throw new Error("No counter awaiting your response");
    if (o.auction_queue.sold_to) throw new Error("Item already sold");
    const min = Number(o.auction_queue.min_offer || 0);
    if (min > 0 && data.newAmount < min) throw new Error(`Minimum offer is $${min}`);
    // The counter-back must sit between the buyer's last offer and the seller's counter.
    const lastBuyerAmount = Number(o.amount || 0);
    const sellerCounter = Number(o.counter_amount || 0);
    if (!(sellerCounter > 0)) throw new Error("No counter awaiting your response");
    if (data.newAmount <= lastBuyerAmount || data.newAmount >= sellerCounter) {
      throw new Error(`Counter must be between $${lastBuyerAmount.toFixed(2)} and $${sellerCounter.toFixed(2)}`);
    }

    const stripe = await getStripeClientForCharge(o.auction_queue.host_id);
    await verifyBuyerPayment(stripe, o.stripe_customer_id, o.stripe_payment_method_id, userId);
    const newCents = Math.round(data.newAmount * 100);
    if (Math.abs(newCents / 100 - data.newAmount) > 1e-9) throw new Error("Use whole cents");
    const hours = data.expiresInHours ?? OFFER_TTL_HOURS;
    const newExpires = new Date(Date.now() + hours * 3600 * 1000).toISOString();

    // New hold for the new complete price first; the earlier hold is released only once the new one exists.
    if (o.payment_intent_id) await verifyOfferIntent(stripe, o, o.auction_queue.host_id);
    const { data: qi } = await (await getAdminClient()).from("auction_queue").select("stream_id").eq("id", o.queue_item_id).maybeSingle();
    const { quoteOfferForBuyer, liveQuoteMetadata, offerSellerRouting, offerApplicationFeeCents } = await import("@/lib/liveOfferPayment.server");
    const routing = await offerSellerRouting(await getAdminClient(), o.auction_queue.host_id);
    const quote = await quoteOfferForBuyer(await getAdminClient(), stripe, {
      buyerId: userId, sellerId: o.auction_queue.host_id, streamId: (qi as any)?.stream_id, itemCents: newCents,
      paymentMethodId: o.stripe_payment_method_id, expectedTotalCents: data.expectedTotalCents, orderRef: `live-offer:${o.id}`,
    });
    let newPiId: string;
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: quote.totalCents,
          currency: "usd",
          customer: o.stripe_customer_id,
          payment_method: o.stripe_payment_method_id,
          capture_method: "manual",
          confirm: true,
          off_session: true,
          description: `Counter-back on "${o.auction_queue.title}"`,
          ...routing, application_fee_amount: offerApplicationFeeCents(liveQuoteMetadata(quote), quote.totalCents, null),
          metadata: {
            kind: "queue_offer_counter_back",
            queue_item_id: o.queue_item_id,
            offer_id: o.id,
            buyer_id: o.buyer_id,
            seller_id: o.auction_queue.host_id,
            ...liveQuoteMetadata(quote),
          },
        },
        { idempotencyKey: `offer:counter_back:r:${o.id}:${newCents}:${quote.totalCents}:${o.last_action_at ?? ""}` },
      );
      if (pi.status !== "requires_capture") {
        await stripe.paymentIntents.cancel(pi.id).catch(() => {});
        await logAbuse(userId, "auth_failed", o.queue_item_id, o.id, { pi_status: pi.status });
        throw new Error("Card could not be re-authorized. Try a different card.");
      }
      newPiId = pi.id;
    } catch (e: any) {
      await logAbuse(userId, "auth_failed", o.queue_item_id, o.id, { error: e?.message });
      throw new Error(e?.message || "Payment authorization failed");
    }

    const { error } = await (await getAdminClient())
      .from("queue_offers" as any)
      .update({
        status: "countered",
        amount: data.newAmount,
        counter_amount: null,
        payment_intent_id: newPiId,
        payment_status: "authorized",
        auth_amount_cents: quote.totalCents,
        turn: "seller",
        last_action_by: "buyer",
        last_action_at: new Date().toISOString(),
        expires_at: newExpires,
      })
      .eq("id", o.id);
    if (error) {
      await stripe.paymentIntents.cancel(newPiId).catch(() => {});
      throw new Error(error.message);
    }
    if (o.payment_intent_id && o.payment_intent_id !== newPiId) await stripe.paymentIntents.cancel(o.payment_intent_id).catch(() => {});

    return { ok: true, newAmount: data.newAmount, totalCents: quote.totalCents, expiresAt: newExpires };
  });
