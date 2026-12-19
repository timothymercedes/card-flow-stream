// Unpaid live auction wins expire 30 minutes after their show ends (Owner rule, Dec 19 2026). Server only.
// Off until the Owner sets UNPAID_WIN_EXPIRY_RELEASED to exactly "true". An order is closed only after the payment
// provider confirms that nothing was paid and nothing is being processed; any doubt leaves the order as it is.
import type { SupabaseClient } from "@supabase/supabase-js";
import { UNPAID_WIN_EXPIRY_SETTING, UNPAID_WIN_WINDOW_MINUTES, unpaidWinState, winCanExpire } from "./unpaidWin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;
export type ExpiryCloser = (buyerId: string, orderId: string, intentId: string | null, nowMs: number) => Promise<{ ok: true } | { ok: false; code: string }>;
export type ExpiryResult = { enabled: boolean; checked: number; expired: number; kept: number; skipped: { orderId: string; why: string }[] };

export const unpaidWinExpiryOn = (env: Record<string, string | undefined>) => env[UNPAID_WIN_EXPIRY_SETTING] === "true";

/** Closes every open payment page and any unfinished payment for one order, on each payment account in use. */
export const closeWinPayments: ExpiryCloser = async (buyerId, orderId, intentId, nowMs) => {
  const { closeOpenCheckouts } = await import("./acceptedOfferRelease.server");
  const { checkoutStripes } = await import("./paymentClients.server");
  for (const stripe of checkoutStripes()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const closed = await closeOpenCheckouts(stripe as any, buyerId, [orderId], intentId ? [intentId] : [], nowMs);
    if (!closed.ok) return { ok: false, code: closed.code };
    if (intentId) {
      // Give back a card hold that was never captured. A payment that already finished was refused just above.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pi = await (stripe as any).paymentIntents.retrieve(intentId).catch(() => null);
      if (pi && ["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(pi.status)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (stripe as any).paymentIntents.cancel(intentId, {}, { idempotencyKey: `unpaid-win-expire:${orderId}` });
      }
    }
  }
  return { ok: true };
};

export async function expireUnpaidWins(db: Db, opts: { env?: Record<string, string | undefined>; nowMs?: number; close?: ExpiryCloser; limit?: number } = {}): Promise<ExpiryResult> {
  const env = opts.env ?? process.env, nowMs = opts.nowMs ?? Date.now(), close = opts.close ?? closeWinPayments;
  const out: ExpiryResult = { enabled: unpaidWinExpiryOn(env), checked: 0, expired: 0, kept: 0, skipped: [] };
  if (!out.enabled) return out;
  const { data: rows, error } = await db.from("orders")
    .select("id, buyer_id, seller_id, stream_id, title, status, payment_status, stripe_payment_intent_id")
    .not("stream_id", "is", null).in("payment_status", ["awaiting_payment", "failed"]).not("status", "in", "(cancelled,canceled,refunded)")
    .order("created_at", { ascending: true }).limit(opts.limit ?? 100);
  if (error) throw new Error("Unpaid wins could not be read.");
  const wins = (rows ?? []).filter(winCanExpire);
  const showIds = [...new Set(wins.map((o) => String(o.stream_id)))];
  const ended = new Map<string, string | null>();
  if (showIds.length) {
    const { data: shows, error: showError } = await db.from("live_streams").select("id, ended_at, title").in("id", showIds);
    if (showError) throw new Error("Shows could not be read.");
    for (const s of shows ?? []) ended.set(String(s.id), (s.ended_at as string | null) ?? null);
  }
  for (const o of wins) {
    out.checked++;
    if (unpaidWinState(ended.get(String(o.stream_id)), nowMs) !== "expired") { out.kept++; continue; }
    try {
      const closed = await close(String(o.buyer_id), String(o.id), (o.stripe_payment_intent_id as string | null) ?? null, nowMs);
      if (!closed.ok) { out.skipped.push({ orderId: String(o.id), why: closed.code }); continue; }
      // Only an order that is still unpaid at this instant changes; a payment that landed meanwhile wins.
      const { data: changed, error: updateError } = await db.from("orders").update({ status: "cancelled", payment_status: "cancelled" })
        .eq("id", o.id).in("payment_status", ["awaiting_payment", "failed"]).not("status", "in", "(cancelled,canceled,refunded)").select("id");
      if (updateError) { out.skipped.push({ orderId: String(o.id), why: "update_failed" }); continue; }
      if (!changed?.length) { out.kept++; continue; }
      out.expired++;
      // Everything below runs once, because only the request that changed the order reaches it.
      await db.from("auction_queue").update({ status: "unsold", order_id: null, sold_to: null, sold_at: null }).eq("order_id", o.id).then(() => undefined, () => undefined);
      await db.rpc("record_unpaid_auction_win", { _buyer_id: o.buyer_id }).then(() => undefined, () => undefined);
      const title = String(o.title ?? "your auction win").slice(0, 80);
      await db.from("notifications").insert([
        { user_id: o.buyer_id, type: "warning", body: `Your win "${title}" was not paid within ${UNPAID_WIN_WINDOW_MINUTES} minutes after the show ended, so it expired. Nothing was charged.`, link: "/orders?tab=cancelled" },
        { user_id: o.seller_id, type: "order", body: `"${title}" was not paid and has expired. It was never a sale and the item is yours to sell again.`, link: "/store?section=orders" },
      ]).then(() => undefined, () => undefined);
    } catch (e) {
      console.error("unpaid win expiry failed", { orderId: o.id, error: e });
      out.skipped.push({ orderId: String(o.id), why: "provider_unconfirmed" });
    }
  }
  return out;
}
