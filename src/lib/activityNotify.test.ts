import { describe, expect, it } from "vitest";
import { activityEventSchema, collabAlert, listingAlert, liveBidAlerts, offerAlert, orderAlert, shareLiveAlert, shoutoutAlert } from "./activityNotify";

const BUYER = "11111111-1111-4111-8111-111111111111", SELLER = "22222222-2222-4222-8222-222222222222", STRANGER = "33333333-3333-4333-8333-333333333333";
const ID = "44444444-4444-4444-8444-444444444444";
const now = Date.parse("2026-12-05T12:00:00Z"), fresh = "2026-12-05T11:58:00Z", stale = "2026-12-05T10:00:00Z";
const order = { buyer_id: BUYER, seller_id: SELLER, title: "Charizard", status: "shipped", payment_status: "resolved", paid_at: null };

describe("activity alerts: only the real counterparty is told, by the person who did it", () => {
  it("rejects events the browser could use to pick a recipient or wording", () => {
    expect(activityEventSchema.parse({ event: "listing_bid", listingId: ID, userId: STRANGER, body: "spam" })).toEqual({ event: "listing_bid", listingId: ID });
    expect(() => activityEventSchema.parse({ event: "follow", followeeId: ID })).toThrow();
    expect(() => activityEventSchema.parse({ event: "anything", userId: ID })).toThrow();
  });
  it("delivered notice goes to the seller only from the buyer of a delivered order", () => {
    expect(orderAlert("order_delivered", BUYER, "b", { ...order, status: "delivered" })?.userId).toBe(SELLER);
    expect(orderAlert("order_delivered", SELLER, "s", { ...order, status: "delivered" })).toBeNull();
  });
  it("cancellation request reaches the other party only after a fresh request by the caller", () => {
    expect(orderAlert("order_cancel_request", BUYER, "b", order, { freshCancelByCaller: true })?.userId).toBe(SELLER);
    expect(orderAlert("order_cancel_request", SELLER, "s", order, { freshCancelByCaller: true })?.userId).toBe(BUYER);
    expect(orderAlert("order_cancel_request", BUYER, "b", order, { freshCancelByCaller: false })).toBeNull();
    expect(orderAlert("order_cancel_request", STRANGER, "x", order, { freshCancelByCaller: true })).toBeNull();
  });
  it("payment retry reminder only from the seller or show host of an unpaid order", () => {
    const unpaid = { ...order, payment_status: "failed" };
    expect(orderAlert("payment_retry", SELLER, "s", unpaid)?.userId).toBe(BUYER);
    expect(orderAlert("payment_retry", STRANGER, "h", unpaid, { streamHostId: STRANGER })?.userId).toBe(BUYER);
    expect(orderAlert("payment_retry", SELLER, "s", { ...unpaid, payment_status: "paid", paid_at: fresh })).toBeNull();
    expect(orderAlert("payment_retry", BUYER, "b", unpaid)).toBeNull();
  });
  it("marketplace bid alert only when the caller is now the top bidder", () => {
    const l = { seller_id: SELLER, title: "Card", current_bid: 25, reserve_price: null, top_bidder_id: BUYER, auction_status: null, auction_ends_at: null };
    expect(listingAlert("listing_bid", BUYER, "b", l, ID, now)).toMatchObject({ userId: SELLER, body: '@b bid $25 on "Card"' });
    expect(listingAlert("listing_bid", STRANGER, "x", l, ID, now)).toBeNull();
  });
  it("below-reserve: seller told only after a real ended auction under reserve; bidder told only of the seller's decision", () => {
    const l = { seller_id: SELLER, title: "Card", current_bid: 10, reserve_price: 50, top_bidder_id: BUYER, auction_status: "active", auction_ends_at: stale };
    expect(listingAlert("below_reserve_ended", STRANGER, "x", l, ID, now)?.userId).toBe(SELLER);
    expect(listingAlert("below_reserve_ended", STRANGER, "x", { ...l, current_bid: 60 }, ID, now)).toBeNull();
    expect(listingAlert("below_reserve_ended", STRANGER, "x", { ...l, auction_ends_at: "2026-12-06T00:00:00Z" }, ID, now)).toBeNull();
    expect(listingAlert("below_reserve_decision", SELLER, "s", { ...l, auction_status: "accepted_below_reserve" }, ID, now)?.userId).toBe(BUYER);
    expect(listingAlert("below_reserve_decision", STRANGER, "x", { ...l, auction_status: "accepted_below_reserve" }, ID, now)).toBeNull();
  });
  it("offers: new offer to the seller from its buyer, answer to the buyer from its seller", () => {
    const o = { buyer_id: BUYER, seller_id: SELLER, amount: 40, status: "pending", created_at: fresh };
    expect(offerAlert("listing_offer", BUYER, "b", o, "Card", ID, now)?.userId).toBe(SELLER);
    expect(offerAlert("listing_offer", BUYER, "b", { ...o, created_at: stale }, "Card", ID, now)).toBeNull();
    expect(offerAlert("offer_response", SELLER, "s", { ...o, status: "rejected" }, "Card", ID, now)).toMatchObject({ userId: BUYER, body: 'Your offer of $40 on "Card" was rejected' });
    expect(offerAlert("offer_response", BUYER, "b", { ...o, status: "accepted" }, "Card", ID, now)).toBeNull();
  });
  it("live bids: seller told; the outbid member only if they really bid lower on this show", () => {
    const s = { seller_id: SELLER, title: "Show", current_item: "Pack", current_bid: 30, current_bidder_id: BUYER };
    expect(liveBidAlerts(BUYER, "b", s, ID, { id: STRANGER, bidOnStream: true, lastAmount: 25 }).map((a) => a.userId)).toEqual([SELLER, STRANGER]);
    expect(liveBidAlerts(BUYER, "b", s, ID, { id: STRANGER, bidOnStream: false, lastAmount: null }).map((a) => a.userId)).toEqual([SELLER]);
    expect(liveBidAlerts(STRANGER, "x", s, ID, null)).toEqual([]);
  });
  it("live collab: invites only from the host with a pending invite; requests and answers only from their real parties", () => {
    expect(collabAlert("collab_invite", SELLER, "h", ID, { invite: { host_id: SELLER, invitee_id: BUYER, status: "pending" }, variant: "collab" })?.userId).toBe(BUYER);
    expect(collabAlert("collab_invite", STRANGER, "x", ID, { invite: { host_id: SELLER, invitee_id: BUYER, status: "pending" }, variant: "collab" })).toBeNull();
    expect(collabAlert("collab_request", BUYER, "b", ID, { request: { host_id: SELLER, requester_id: BUYER, status: "pending" } })?.userId).toBe(SELLER);
    expect(collabAlert("collab_response", SELLER, "h", ID, { request: { host_id: SELLER, requester_id: BUYER, status: "accepted" } })?.userId).toBe(BUYER);
    expect(collabAlert("collab_response", STRANGER, "x", ID, { request: { host_id: SELLER, requester_id: BUYER, status: "accepted" } })).toBeNull();
  });
  it("share and shout-out need the real message or fresh shout-out", () => {
    expect(shareLiveAlert(BUYER, "b", SELLER, ID, true, true)?.userId).toBe(SELLER);
    expect(shareLiveAlert(BUYER, "b", SELLER, ID, false, true)).toBeNull();
    const so = { buyer_id: BUYER, seller_id: SELLER, stream_id: ID, amount: 5, message: "hi", created_at: fresh };
    expect(shoutoutAlert(BUYER, "b", so, now)?.userId).toBe(SELLER);
    expect(shoutoutAlert(STRANGER, "x", so, now)).toBeNull();
  });
});
