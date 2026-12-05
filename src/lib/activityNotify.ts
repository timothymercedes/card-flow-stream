// Pure rules for member-to-member activity alerts (orders, offers, bids, follows, live shows).
// The server loads the real rows and asks these rules who, if anyone, may be told what;
// the browser only names the event and the record, never the recipient or the wording.
// Not here on purpose: new followers and shipped/delivered/cancelled notices to buyers are sent by
// database triggers (notify_new_follower, notify_order_status); adding them here would send twice.
import { z } from "zod";

const uuid = z.string().uuid();

export const activityEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("order_cancel_request"), orderId: uuid }),
  z.object({ event: z.literal("order_delivered"), orderId: uuid }),
  z.object({ event: z.literal("order_payment_resolved"), orderId: uuid, variant: z.enum(["store", "live"]) }),
  z.object({ event: z.literal("payment_retry"), orderId: uuid }),
  z.object({ event: z.literal("share_live"), streamId: uuid, recipientId: uuid }),
  z.object({ event: z.literal("collab_invite"), streamId: uuid, inviteeId: uuid, variant: z.enum(["collab", "flex", "cohost"]) }),
  z.object({ event: z.literal("collab_request"), streamId: uuid }),
  z.object({ event: z.literal("collab_response"), requestId: uuid }),
  z.object({ event: z.literal("listing_bid"), listingId: uuid }),
  z.object({ event: z.literal("listing_offer"), offerId: uuid }),
  z.object({ event: z.literal("listing_order"), listingId: uuid }),
  z.object({ event: z.literal("offer_response"), offerId: uuid }),
  z.object({ event: z.literal("below_reserve_ended"), listingId: uuid }),
  z.object({ event: z.literal("below_reserve_decision"), listingId: uuid }),
  z.object({ event: z.literal("live_bid"), streamId: uuid, previousBidderId: uuid.optional() }),
  z.object({ event: z.literal("shoutout"), shoutoutId: uuid }),
]);
export type ActivityEvent = z.infer<typeof activityEventSchema>;

export type Alert = { userId: string; type: string; body: string; link: string };

/** Records younger than this count as "just happened" for events that follow a fresh write. */
export const FRESH_MINUTES = 10;
export const isFresh = (createdAt: string | null | undefined, now: number) =>
  !!createdAt && now - new Date(createdAt).getTime() <= FRESH_MINUTES * 60_000;

type Order = { buyer_id: string | null; seller_id: string | null; title: string | null; status: string | null; payment_status: string | null; paid_at: string | null };
const t = (s: string | null | undefined) => s || "your item";
const money = (n: unknown) => { const v = Number(n || 0); return Number.isInteger(v) ? String(v) : v.toFixed(2); };

export function orderAlert(event: "order_cancel_request" | "order_delivered" | "order_payment_resolved" | "payment_retry",
  caller: string, callerName: string, o: Order, opts: { variant?: "store" | "live"; streamHostId?: string | null; freshCancelByCaller?: boolean } = {}): Alert | null {
  const isBuyer = o.buyer_id === caller, isSeller = o.seller_id === caller || (!!opts.streamHostId && opts.streamHostId === caller);
  switch (event) {
    case "order_cancel_request": {
      if (!opts.freshCancelByCaller || (!isBuyer && o.seller_id !== caller)) return null;
      const to = isBuyer ? o.seller_id : o.buyer_id;
      return to ? { userId: to, type: "order", body: `${callerName} requested cancellation on "${t(o.title)}"`, link: isBuyer ? "/store" : "/orders" } : null;
    }
    case "order_delivered":
      return isBuyer && o.status === "delivered" && o.seller_id ? { userId: o.seller_id, type: "order", body: `Buyer marked "${t(o.title)}" as delivered ✅`, link: "/store" } : null;
    case "order_payment_resolved":
      if (!isSeller || o.payment_status !== "resolved" || !o.buyer_id) return null;
      return opts.variant === "live"
        ? { userId: o.buyer_id, type: "payment", body: `✓ Payment for "${t(o.title)}" was marked resolved. You can keep bidding.`, link: "/orders" }
        : { userId: o.buyer_id, type: "order", body: `Payment for "${t(o.title)}" was marked resolved by the seller.`, link: "/orders" };
    case "payment_retry":
      return isSeller && o.buyer_id && !o.paid_at && ["failed", "chargeback", "awaiting_payment", "processing", "pending"].includes(o.payment_status || "")
        ? { userId: o.buyer_id, type: "payment_failed", body: `❗ Payment for "${t(o.title)}" failed — please retry payment to keep bidding.`, link: "/orders" } : null;
  }
}

type Listing = { seller_id: string | null; title: string | null; current_bid: number | null; reserve_price: number | null; top_bidder_id: string | null; auction_status: string | null; auction_ends_at: string | null };

export function listingAlert(event: "listing_bid" | "listing_order" | "below_reserve_ended" | "below_reserve_decision",
  caller: string, callerName: string, l: Listing, listingId: string, now: number, opts: { freshOrderByCaller?: boolean } = {}): Alert | null {
  const link = `/market/${listingId}`;
  switch (event) {
    case "listing_bid":
      return l.top_bidder_id === caller && l.seller_id && l.seller_id !== caller
        ? { userId: l.seller_id, type: "bid", body: `@${callerName} bid $${money(l.current_bid)} on "${t(l.title)}"`, link } : null;
    case "listing_order":
      return opts.freshOrderByCaller && l.seller_id && l.seller_id !== caller
        ? { userId: l.seller_id, type: "order", body: `New order from @${callerName} for "${t(l.title)}"`, link: "/orders" } : null;
    case "below_reserve_ended": {
      const ended = !!l.auction_ends_at && new Date(l.auction_ends_at).getTime() <= now;
      const below = l.reserve_price != null && Number(l.current_bid || 0) < Number(l.reserve_price);
      const undecided = !["accepted_below_reserve", "declined_below_reserve"].includes(l.auction_status || "");
      return ended && below && undecided && l.seller_id
        ? { userId: l.seller_id, type: "bid", body: `Auction "${t(l.title)}" ended below reserve. Top bid: $${Number(l.current_bid || 0).toFixed(0)} — accept or decline.`, link } : null;
    }
    case "below_reserve_decision":
      if (l.seller_id !== caller || !l.top_bidder_id) return null;
      if (l.auction_status === "accepted_below_reserve") return { userId: l.top_bidder_id, type: "bid", body: `Seller accepted your $${money(l.current_bid)} bid on "${t(l.title)}" — complete checkout!`, link };
      if (l.auction_status === "declined_below_reserve") return { userId: l.top_bidder_id, type: "bid", body: `Seller declined your $${money(l.current_bid)} bid on "${t(l.title)}" — reserve not met`, link };
      return null;
  }
}

type Offer = { buyer_id: string; seller_id: string; amount: number | null; status: string | null; created_at: string | null };

export function offerAlert(event: "listing_offer" | "offer_response", caller: string, callerName: string, o: Offer, listingTitle: string | null, listingId: string, now: number): Alert | null {
  const link = `/market/${listingId}`;
  if (event === "listing_offer")
    return o.buyer_id === caller && o.status === "pending" && isFresh(o.created_at, now) && o.seller_id !== caller
      ? { userId: o.seller_id, type: "offer", body: `@${callerName} offered $${money(o.amount)} on "${t(listingTitle)}"`, link } : null;
  return o.seller_id === caller && ["accepted", "rejected", "declined", "countered"].includes(o.status || "")
    ? { userId: o.buyer_id, type: "offer", body: `Your offer of $${money(o.amount)} on "${t(listingTitle)}" was ${o.status}`, link } : null;
}

type Invite = { host_id: string; invitee_id: string; status: string | null };
type JoinRequest = { host_id: string; requester_id: string; status: string | null };

export function collabAlert(event: "collab_invite" | "collab_request" | "collab_response", caller: string, callerName: string, streamId: string,
  rec: { invite?: Invite | null; request?: JoinRequest | null; variant?: "collab" | "flex" | "cohost"; streamTitle?: string | null }): Alert | null {
  const link = `/live/${streamId}`;
  if (event === "collab_invite") {
    const i = rec.invite;
    if (!i || i.host_id !== caller || i.status !== "pending") return null;
    const body = rec.variant === "flex" ? `✨ @${callerName} invited you to a Flex Live`
      : rec.variant === "cohost" ? `🤝 @${callerName} invited you to co-host "${rec.streamTitle || "their live"}"`
      : `🤝 @${callerName} invited you to collab on their live`;
    return { userId: i.invitee_id, type: "collab_invite", body, link };
  }
  const r = rec.request;
  if (!r) return null;
  if (event === "collab_request")
    return r.requester_id === caller && r.status === "pending" ? { userId: r.host_id, type: "collab_request", body: `🙋 @${callerName} wants to collab on your live`, link } : null;
  if (r.host_id !== caller || !["accepted", "declined"].includes(r.status || "")) return null;
  return { userId: r.requester_id, type: "collab_response", link,
    body: r.status === "accepted" ? `✅ @${callerName} approved your collab request` : `❌ @${callerName} declined your collab request` };
}

type Stream = { seller_id: string | null; title: string | null; current_item: string | null; current_bid: number | null; current_bidder_id: string | null };

/** Seller hears about the bid; the person just outbid hears only if they really bid on this show below the new price. */
export function liveBidAlerts(caller: string, callerName: string, s: Stream, streamId: string, prev: { id: string; bidOnStream: boolean; lastAmount: number | null } | null): Alert[] {
  if (s.current_bidder_id !== caller) return [];
  const item = s.current_item || s.title || "this item", link = `/live/${streamId}`, amount = money(s.current_bid);
  const out: Alert[] = [];
  if (s.seller_id && s.seller_id !== caller) out.push({ userId: s.seller_id, type: "bid", body: `@${callerName} bid $${amount} on "${item}"`, link });
  if (prev && prev.id !== caller && prev.bidOnStream && Number(prev.lastAmount || 0) < Number(s.current_bid || 0))
    out.push({ userId: prev.id, type: "outbid", body: `You were outbid on "${item}" — now $${amount}`, link });
  return out;
}

export function shoutoutAlert(caller: string, callerName: string, s: { buyer_id: string; seller_id: string; stream_id: string; amount: number | null; message: string | null; created_at: string | null }, now: number): Alert | null {
  return s.buyer_id === caller && s.seller_id !== caller && isFresh(s.created_at, now)
    ? { userId: s.seller_id, type: "shoutout", body: `📣 @${callerName} ($${money(s.amount)}): "${(s.message || "").slice(0, 140)}"`, link: `/live/${s.stream_id}` } : null;
}

export function shareLiveAlert(caller: string, callerName: string, recipientId: string, streamId: string, sentDmToRecipient: boolean, streamExists: boolean): Alert | null {
  return sentDmToRecipient && streamExists && recipientId !== caller
    ? { userId: recipientId, type: "share_live", body: `@${callerName} shared a LIVE auction with you — tap to join`, link: `/live/${streamId}` } : null;
}

