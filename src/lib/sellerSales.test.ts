import { describe, expect, it } from "vitest";
import { buildSalesRows, canCancelUnpaid, canRemind, canRepost, offerTab, orderTab, repostNote, tabCounts } from "./sellerSales";

const now = Date.parse("2026-12-08T17:00:00Z");
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();
const seller = "11111111-1111-1111-1111-111111111111", buyer = "22222222-2222-2222-2222-222222222222";
const listing = { id: "l1", seller_id: seller, title: "Dark Dugtrio", price: 100, image_url: "https://x.test/a.jpg", closed_at: minsAgo(181), closed_by: "offer", closed_winner_id: buyer, expires_at: "2027-01-30T00:00:00Z", product_details: {} };
const order = { id: "of1", seller_id: seller, listing_id: "l1", buyer_id: buyer, amount: 60.8, shipping_amount: 0.8, status: "pending", payment_status: "awaiting_payment", created_at: minsAgo(180), idempotency_key: "offer:of1" };

describe("Seller Hub offers and sales", () => {
  it("sorts offers into the right tabs", () => {
    const o = { id: "a", listing_id: "l1", buyer_id: buyer, amount: 60, created_at: minsAgo(5) };
    expect(offerTab({ ...o, status: "pending", expires_at: new Date(now + 1000).toISOString() }, now)).toBe("incoming");
    expect(offerTab({ ...o, status: "pending", expires_at: minsAgo(1) }, now)).toBe("expired");
    expect(offerTab({ ...o, status: "accepted" }, now)).toBe("awaiting_payment");
    expect(offerTab({ ...o, status: "rejected" }, now)).toBe("declined");
    expect(offerTab({ ...o, status: "expired" }, now)).toBe("expired");
    expect(offerTab({ ...o, status: "cancelled" }, now)).toBe("cancelled");
  });
  it("a counteroffer waits with the open offers and the buyer's old price can no longer be accepted", () => {
    const o = { id: "c1", listing_id: "l1", buyer_id: buyer, amount: 60, counter_amount: 75, status: "countered", created_at: minsAgo(5), expires_at: new Date(now + 3_600_000).toISOString() };
    const open = { ...listing, closed_at: null, closed_by: null, closed_winner_id: null };
    const [row] = buildSalesRows({ sellerId: seller, offers: [o], orders: [], listings: [open], buyerNames: {}, lastReminders: {}, nowMs: now });
    expect(row).toMatchObject({ tab: "incoming", offeredCents: 6000, counterCents: 7500, awaitingBuyer: true, canAccept: false, canCounter: false, canDecline: true });
    const [pending] = buildSalesRows({ sellerId: seller, offers: [{ ...o, status: "pending", counter_amount: null }], orders: [], listings: [open], buyerNames: {}, lastReminders: {}, nowMs: now });
    expect(pending).toMatchObject({ canAccept: true, canCounter: true, awaitingBuyer: false, counterCents: null });
    expect(offerTab({ ...o, expires_at: minsAgo(1) }, now)).toBe("expired");
  });
  it("an unpaid order is never a completed sale", () => {
    expect(orderTab(order)).toBe("awaiting_payment");
    expect(orderTab({ ...order, payment_status: "paid" })).toBe("completed");
    expect(orderTab({ ...order, status: "cancelled", payment_status: "cancelled" })).toBe("cancelled");
    expect(orderTab({ ...order, payment_status: "failed" })).toBeNull();
  });
  it("a seller may cancel an unpaid accepted offer only after the 3-hour window", () => {
    expect(canCancelUnpaid(order, listing, true, seller, seller, now).ok).toBe(true);
    const early = canCancelUnpaid(order, { ...listing, closed_at: minsAgo(179) }, true, seller, seller, now);
    expect(early).toMatchObject({ ok: false, reason: "window_open" });
  });
  it("never cancels a paid order, a live sale or another seller's sale here", () => {
    expect(canCancelUnpaid({ ...order, payment_status: "paid" }, listing, true, seller, seller, now)).toMatchObject({ ok: false, reason: "not_unpaid" });
    expect(canCancelUnpaid({ ...order, stream_id: "s" }, listing, true, seller, seller, now)).toMatchObject({ ok: false, reason: "live_order" });
    expect(canCancelUnpaid(order, listing, true, seller, "someone-else", now)).toMatchObject({ ok: false, reason: "not_yours" });
  });
  it("allows one payment reminder per window and none in the first minutes", () => {
    const fresh = { ...listing, closed_at: minsAgo(2) };
    expect(canRemind(order, fresh, true, null, now).ok).toBe(false);
    const mid = { ...listing, closed_at: minsAgo(166) };
    expect(canRemind(order, mid, true, null, now).ok).toBe(true);
    expect(canRemind(order, mid, true, minsAgo(4), now).ok).toBe(false);
    expect(canRemind(order, mid, true, minsAgo(181), now).ok).toBe(true);
    expect(canRemind({ ...order, payment_status: "paid" }, mid, true, null, now).ok).toBe(false);
  });
  it("cancelling does not repost: the item waits until the seller reposts it", () => {
    const waiting = { ...listing, closed_at: null, closed_by: null, closed_winner_id: null, expires_at: minsAgo(0), product_details: { repost: { eligible: true, cancelled_at: minsAgo(0), restore_expires_at: "2027-01-30T00:00:00Z", source: "offer" } } };
    expect(repostNote(listing)).toBeNull();
    expect(repostNote(waiting)?.eligible).toBe(true);
    const r = canRepost(waiting, seller, 0, now);
    expect(r).toMatchObject({ ok: true, expiresAt: "2027-01-30T00:00:00.000Z" });
  });
  it("refuses to repost while a sale is still active or the item is still held", () => {
    const note = { repost: { eligible: true, cancelled_at: minsAgo(1), restore_expires_at: null, source: "offer" } };
    expect(canRepost({ ...listing, product_details: note }, seller, 0, now).ok).toBe(false);
    expect(canRepost({ ...listing, closed_at: null, product_details: note }, seller, 1, now).ok).toBe(false);
    expect(canRepost({ ...listing, closed_at: null, product_details: note }, "other", 0, now).ok).toBe(false);
    expect(canRepost({ ...listing, closed_at: null, product_details: {} }, seller, 0, now).ok).toBe(false);
  });
  it("shows listed, offered and accepted prices and the pay-by time", () => {
    const rows = buildSalesRows({ sellerId: seller, nowMs: now, buyerNames: { [buyer]: "timmy" }, lastReminders: {},
      offers: [{ id: "of1", listing_id: "l1", buyer_id: buyer, amount: 60, status: "accepted", created_at: minsAgo(40) }, { id: "of2", listing_id: "l1", buyer_id: buyer, amount: 50, status: "rejected", created_at: minsAgo(50) }],
      orders: [order], listings: [listing] });
    // One entry per sale: the unpaid order is the entry, so the accepted offer is not listed a second time.
    expect(rows.find((r) => r.key === "offer:of1")).toBeUndefined();
    const waiting = rows.find((r) => r.key === "order:of1")!;
    expect(waiting).toMatchObject({ tab: "awaiting_payment", listedCents: 10_000, offeredCents: 6_000, acceptedCents: 6_000, paymentStatus: "awaiting_payment", buyerName: "timmy", canCancel: true });
    expect(waiting.payBy).toBe(new Date(Date.parse(listing.closed_at) + 180 * 60_000).toISOString());
    expect(tabCounts(rows)).toMatchObject({ awaiting_payment: 1, declined: 1, completed: 0, repost: 0 });
    expect(tabCounts(rows)).not.toHaveProperty("accepted");
  });
});

import { cancelRepostReleased } from "./sellerSales";
describe("cancel and repost stay closed until released", () => {
  it("opens only for the exact released setting", () => {
    expect(cancelRepostReleased(undefined)).toBe(false);
    expect(cancelRepostReleased("")).toBe(false);
    expect(cancelRepostReleased("TRUE")).toBe(false);
    expect(cancelRepostReleased("1")).toBe(false);
    expect(cancelRepostReleased("true")).toBe(true);
  });
});
