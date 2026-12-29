// Server side of member-to-member activity alerts. Loads the real records with the
// privileged client, lets the pure rules in activityNotify.ts decide, and writes the bell notice.
import { acceptedNoticeKind } from "./noticeKinds";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  collabAlert, isFresh, listingAlert, liveBidAlerts, offerAlert, orderAlert, shareLiveAlert, shoutoutAlert,
  type ActivityEvent, type Alert,
} from "./activityNotify";

const db = supabaseAdmin as any;

async function blockedEitherWay(a: string, b: string): Promise<boolean> {
  const { data } = await db.from("user_blocks").select("blocker_id")
    .or(`and(blocker_id.eq.${a},blocked_id.eq.${b}),and(blocker_id.eq.${b},blocked_id.eq.${a})`).limit(1);
  return !!data?.length;
}

// Same person, same notice, same place within the window = a repeat click; sender_id is not reliable here
// because the database fills it from the signed-in user, which is empty for server writes.
async function sentRecently(a: Alert, minutes: number): Promise<boolean> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { data } = await db.from("notifications").select("id").eq("user_id", a.userId).eq("type", acceptedNoticeKind(a.type)).eq("link", a.link)
    .eq("body", a.body).gte("created_at", since).limit(1);
  return !!data?.length;
}

const ORDER_COLS = "buyer_id, seller_id, title, status, payment_status, paid_at, stream_id";
const LISTING_COLS = "seller_id, title, current_bid, reserve_price, top_bidder_id, auction_status, auction_ends_at";

async function decide(caller: string, name: string, e: ActivityEvent): Promise<{ alerts: Alert[]; dedupeMinutes: number }> {
  const now = Date.now();
  const one = (a: Alert | null, dedupeMinutes = 0) => ({ alerts: a ? [a] : [], dedupeMinutes });
  switch (e.event) {
    case "order_cancel_request": case "order_delivered": case "order_payment_resolved": case "payment_retry": {
      const { data: o } = await db.from("orders").select(ORDER_COLS).eq("id", e.orderId).maybeSingle();
      if (!o) return one(null);
      let streamHostId: string | null = null, freshCancelByCaller = false;
      if (o.stream_id && (e.event === "order_payment_resolved" || e.event === "payment_retry")) {
        const { data: s } = await db.from("live_streams").select("seller_id").eq("id", o.stream_id).maybeSingle();
        streamHostId = s?.seller_id ?? null;
      }
      if (e.event === "order_cancel_request") {
        const { data: c } = await db.from("order_cancellations").select("created_at").eq("order_id", e.orderId).eq("requested_by", caller)
          .in("status", ["pending", "escalated"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
        freshCancelByCaller = isFresh(c?.created_at, now);
      }
      const variant = e.event === "order_payment_resolved" ? e.variant : undefined;
      return one(orderAlert(e.event, caller, name, o, { ...(variant ? { variant } : {}), streamHostId, freshCancelByCaller }), e.event === "payment_retry" ? 30 : 5);
    }
    case "listing_bid": case "listing_order": case "below_reserve_ended": case "below_reserve_decision": {
      const { data: l } = await db.from("listings").select(LISTING_COLS).eq("id", e.listingId).maybeSingle();
      if (!l) return one(null);
      let freshOrderByCaller = false;
      if (e.event === "listing_order") {
        const { data: ord } = await db.from("orders").select("created_at").eq("listing_id", e.listingId).eq("buyer_id", caller)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        freshOrderByCaller = isFresh(ord?.created_at, now);
      }
      const a = listingAlert(e.event, caller, name, l, e.listingId, now, { freshOrderByCaller });
      if (a && e.event === "below_reserve_ended") {
        // Whoever opens the ended auction may trigger it, but the seller hears it once.
        const { data: prior } = await db.from("notifications").select("id").eq("user_id", a.userId).eq("link", a.link).like("body", "Auction %ended below reserve%").limit(1);
        return { alerts: prior?.length ? [] : [a], dedupeMinutes: 0 };
      }
      return one(a, e.event === "listing_bid" ? 0 : 5);
    }
    case "listing_offer": case "offer_response": {
      const { data: o } = await db.from("offers").select("listing_id, buyer_id, seller_id, amount, status, created_at").eq("id", e.offerId).maybeSingle();
      if (!o) return one(null);
      const { data: l } = await db.from("listings").select("title").eq("id", o.listing_id).maybeSingle();
      return one(offerAlert(e.event, caller, name, o, l?.title ?? null, o.listing_id, now), 1);
    }
    case "collab_invite": {
      const [{ data: invite }, { data: s }] = await Promise.all([
        db.from("stream_collab_invites").select("host_id, invitee_id, status").eq("stream_id", e.streamId).eq("invitee_id", e.inviteeId)
          .eq("host_id", caller).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        db.from("live_streams").select("title").eq("id", e.streamId).maybeSingle(),
      ]);
      return one(collabAlert("collab_invite", caller, name, e.streamId, { invite, variant: e.variant, streamTitle: s?.title ?? null }), 5);
    }
    case "collab_request": {
      const { data: request } = await db.from("stream_collab_join_requests").select("host_id, requester_id, status").eq("stream_id", e.streamId)
        .eq("requester_id", caller).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return one(collabAlert("collab_request", caller, name, e.streamId, { request }), 5);
    }
    case "collab_response": {
      const { data: request } = await db.from("stream_collab_join_requests").select("stream_id, host_id, requester_id, status").eq("id", e.requestId).maybeSingle();
      return one(request ? collabAlert("collab_response", caller, name, request.stream_id, { request }) : null, 5);
    }
    case "live_bid": {
      const { data: s } = await db.from("live_streams").select("seller_id, title, current_item, current_bid, current_bidder_id").eq("id", e.streamId).maybeSingle();
      if (!s) return one(null);
      let prev: { id: string; bidOnStream: boolean; lastAmount: number | null } | null = null;
      if (e.previousBidderId && e.previousBidderId !== caller) {
        const { data: b } = await db.from("live_bids").select("amount").eq("stream_id", e.streamId).eq("bidder_id", e.previousBidderId)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        prev = { id: e.previousBidderId, bidOnStream: !!b, lastAmount: b?.amount ?? null };
      }
      return { alerts: liveBidAlerts(caller, name, s, e.streamId, prev), dedupeMinutes: 0 };
    }
    case "shoutout": {
      const { data: so } = await db.from("stream_shoutouts").select("buyer_id, seller_id, stream_id, amount, message, created_at").eq("id", e.shoutoutId).maybeSingle();
      return one(so ? shoutoutAlert(caller, name, so, now) : null);
    }
    case "share_live": {
      const since = new Date(now - 10 * 60_000).toISOString();
      const [{ data: dm }, { data: s }] = await Promise.all([
        db.from("direct_messages").select("id").eq("sender_id", caller).eq("recipient_id", e.recipientId).gte("created_at", since)
          .like("content", `%/live/${e.streamId}%`).limit(1),
        db.from("live_streams").select("id").eq("id", e.streamId).maybeSingle(),
      ]);
      return one(shareLiveAlert(caller, name, e.recipientId, e.streamId, !!dm?.length, !!s), 10);
    }
  }
}

/** Sends the bell notice(s) an event allows. Never throws for a refused or unmatched event. */
export async function sendActivityAlert(callerId: string, e: ActivityEvent) {
  const { data: me } = await db.from("profiles").select("username").eq("id", callerId).maybeSingle();
  const name: string = me?.username || "Someone";
  const { alerts, dedupeMinutes } = await decide(callerId, name, e);
  if (!alerts.length) return { ok: false as const, sent: 0, reason: "not_allowed" };
  let sent = 0;
  for (const a of alerts) {
    if (a.userId === callerId) continue;
    if (await blockedEitherWay(callerId, a.userId)) continue;
    if (dedupeMinutes > 0 && (await sentRecently(a, dedupeMinutes))) continue;
    const { error } = await db.from("notifications").insert({ user_id: a.userId, sender_id: callerId, type: acceptedNoticeKind(a.type), body: a.body, link: a.link });
    if (error) console.error("activity notify insert failed", e.event, error.message); else sent++;
  }
  return { ok: true as const, sent };
}
