import { describe, it, expect } from "vitest";
import { OFFER_PAY_WINDOW_MINUTES, checkoutVerdict, intentBlocksRelease, offerPastDeadline, offerPayDeadline, parseExpiryStart, releaseFailureFromDb, sessionsForOrders } from "./acceptedOfferRelease";
import { closeOpenCheckouts, expireDueAcceptedOffers, releaseAcceptedOffer, type ReleaseStripe } from "./acceptedOfferRelease.server";
import { offerOrderWithinOffer } from "./acceptedOfferOrder";

const START = "2026-12-10T00:00:00Z";
const buyer = "00000000-0000-4000-8000-00000000000b", other = "00000000-0000-4000-8000-00000000000c";
const at = (iso: string) => Date.parse(iso);

describe("accepted offer: the 30-minute payment time", () => {
  it("is 30 minutes", () => expect(OFFER_PAY_WINDOW_MINUTES).toBe(30));
  it("has no deadline while the setting is missing or unreadable", () => {
    expect(parseExpiryStart(undefined)).toBeNull();
    expect(parseExpiryStart("soon")).toBeNull();
    expect(offerPayDeadline("2026-12-10T10:00:00Z", undefined)).toBeNull();
  });
  it("never expires an offer accepted before the switch-on time", () => {
    expect(offerPayDeadline("2026-12-07T16:12:20Z", START)).toBeNull();
    expect(offerPastDeadline("2026-12-07T16:12:20Z", START, at("2026-12-20T00:00:00Z"))).toBe(false);
  });
  it("gives an offer accepted afterwards exactly 30 minutes", () => {
    expect(offerPayDeadline("2026-12-10T10:00:00Z", START)?.toISOString()).toBe("2026-12-10T10:30:00.000Z");
    expect(offerPastDeadline("2026-12-10T10:00:00Z", START, at("2026-12-10T10:29:59Z"))).toBe(false);
    expect(offerPastDeadline("2026-12-10T10:00:00Z", START, at("2026-12-10T10:30:00Z"))).toBe(true);
  });
});

describe("accepted offer: open payment pages", () => {
  const s = (id: string, status: string, payment_status: string, orders: string) => ({ id, status, payment_status, metadata: { order_ids: orders } });
  it("only looks at pages opened for these orders", () => {
    expect(sessionsForOrders([s("a", "open", "unpaid", "o1,o2"), s("b", "open", "unpaid", "o9")], ["o2"]).map((x) => x.id)).toEqual(["a"]);
  });
  it("closes open pages and ignores ones that already ran out", () => {
    expect(checkoutVerdict([s("a", "open", "unpaid", "o1"), s("b", "expired", "unpaid", "o1")])).toEqual({ block: null, toExpire: ["a"] });
  });
  it("a paid page blocks the release; a bank payment still on its way blocks it too", () => {
    expect(checkoutVerdict([s("a", "complete", "paid", "o1")]).block).toBe("paid");
    expect(checkoutVerdict([s("a", "complete", "unpaid", "o1")]).block).toBe("processing");
    expect(intentBlocksRelease("succeeded")).toBe("paid");
    expect(intentBlocksRelease("processing")).toBe("processing");
    expect(intentBlocksRelease("requires_payment_method")).toBeNull();
  });
  it("an unknown database answer is treated as a failure, never as success", () => expect(releaseFailureFromDb("something")).toBe("error"));
});

describe("accepted offer: the item is never charged above the offer", () => {
  it("accepts the offer price and a coupon below it, refuses the listing price", () => {
    expect(offerOrderWithinOffer({ amount: 2.8, shipping_amount: 0.8 }, 2)).toBe(true);
    expect(offerOrderWithinOffer({ amount: 2.3, shipping_amount: 0.8 }, 2)).toBe(true);
    expect(offerOrderWithinOffer({ amount: 95.13, shipping_amount: 0.8 }, 2)).toBe(false);
  });
});

/** A stand-in payment provider that records what it was asked to do. */
function fakeStripe(sessions: Array<{ id: string; status: string; payment_status: string; metadata: { order_ids: string } }>, opts: { intent?: string; expireFails?: boolean } = {}) {
  const calls: string[] = [];
  const stripe: ReleaseStripe = {
    customers: { search: async () => ({ data: [{ id: "cus_1" }] }) },
    checkout: { sessions: {
      list: async () => ({ data: sessions }),
      expire: async (id) => { calls.push(`expire:${id}`); if (opts.expireFails) throw new Error("not open"); const x = sessions.find((v) => v.id === id)!; x.status = "expired"; return x; },
      retrieve: async (id) => sessions.find((v) => v.id === id)!,
    } },
    paymentIntents: { retrieve: async () => ({ status: opts.intent ?? "requires_payment_method" }) },
  };
  return { stripe, calls };
}

/** A stand-in database holding one accepted offer, its listing and (optionally) its unpaid order. */
function fakeDb(p: { offerStatus?: string; orders?: Array<{ id: string; payment_status: string; stripe_payment_intent_id: string | null }>; rpc?: { data?: unknown; error?: { code?: string; message?: string } | null }; closedAt?: string }) {
  const rpcCalls: Array<Record<string, unknown>> = [];
  const offer = { id: "offer-1", buyer_id: buyer, status: p.offerStatus ?? "accepted", listing_id: "listing-1" };
  const orders = p.orders ?? [{ id: "order-1", payment_status: "awaiting_payment", stripe_payment_intent_id: null }];
  const db = {
    from: (table: string) => {
      let paidOnly = false;
      const chain: any = {
        select: () => chain, eq: () => chain, in: () => chain, gte: () => chain, lte: () => chain, order: () => chain, limit: () => chain,
        neq: () => { paidOnly = true; return chain; },
        maybeSingle: async () => ({ data: table === "offers" ? offer : null, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ error: null, data:
          table === "orders" ? (paidOnly ? orders.filter((o) => o.payment_status !== "awaiting_payment").map(() => ({ listing_id: "listing-1", buyer_id: buyer })) : orders)
          : table === "offers" ? [offer]
          : [{ id: "listing-1", closed_winner_id: buyer, closed_at: p.closedAt ?? "2026-12-10T10:00:00Z" }] }),
      };
      return chain;
    },
    rpc: async (_name: string, args: Record<string, unknown>) => { rpcCalls.push(args); return p.rpc ?? { data: { ok: true, listing_id: "listing-1" }, error: null }; },
  };
  return { db, rpcCalls };
}

describe("accepted offer: cancelling", () => {
  it("another member is refused before anything is asked of the payment provider or the database function", async () => {
    const { db, rpcCalls } = fakeDb({}); const { stripe, calls } = fakeStripe([]);
    expect(await releaseAcceptedOffer(db, { offerId: "offer-1", buyerId: other, reason: "buyer_cancelled" }, [stripe])).toEqual({ ok: false, code: "not_yours" });
    expect(rpcCalls).toHaveLength(0); expect(calls).toHaveLength(0);
  });
  it("closes the open payment page first, then releases", async () => {
    const { db, rpcCalls } = fakeDb({}); const { stripe, calls } = fakeStripe([{ id: "cs_1", status: "open", payment_status: "unpaid", metadata: { order_ids: "order-1" } }]);
    expect(await releaseAcceptedOffer(db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [stripe])).toEqual({ ok: true, listingId: "listing-1", checkoutsClosed: 1 });
    expect(calls).toEqual(["expire:cs_1"]);
    expect(rpcCalls[0]).toMatchObject({ _offer_id: "offer-1", _buyer_id: buyer, _reason: "buyer_cancelled", _expected_intent: null });
  });
  it("a paid order, a paid page or a payment in progress each stop the cancel with nothing released", async () => {
    const paidOrder = fakeDb({ orders: [{ id: "order-1", payment_status: "paid", stripe_payment_intent_id: "pi_1" }] });
    expect(await releaseAcceptedOffer(paidOrder.db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [fakeStripe([]).stripe])).toEqual({ ok: false, code: "already_paid" });
    const paidPage = fakeDb({});
    expect(await releaseAcceptedOffer(paidPage.db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [fakeStripe([{ id: "cs_1", status: "complete", payment_status: "paid", metadata: { order_ids: "order-1" } }]).stripe])).toEqual({ ok: false, code: "already_paid" });
    const processing = fakeDb({ orders: [{ id: "order-1", payment_status: "awaiting_payment", stripe_payment_intent_id: "pi_1" }] });
    expect(await releaseAcceptedOffer(processing.db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [fakeStripe([], { intent: "processing" }).stripe])).toEqual({ ok: false, code: "payment_processing" });
    expect([paidOrder.rpcCalls, paidPage.rpcCalls, processing.rpcCalls].every((c) => c.length === 0)).toBe(true);
  });
  it("a page that cannot be confirmed closed stops the cancel", async () => {
    const { stripe } = fakeStripe([{ id: "cs_1", status: "open", payment_status: "unpaid", metadata: { order_ids: "order-1" } }], { expireFails: true });
    expect(await closeOpenCheckouts(stripe, buyer, ["order-1"], [], Date.now())).toEqual({ ok: false, code: "payment_started" });
  });
  it("says so plainly while the database change is not applied, and changes nothing", async () => {
    const { db } = fakeDb({ rpc: { data: null, error: { code: "PGRST202", message: "Could not find the function" } } });
    expect(await releaseAcceptedOffer(db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [])).toEqual({ ok: false, code: "not_enabled" });
  });
  it("passes the database's refusal on", async () => {
    const { db } = fakeDb({ rpc: { data: { ok: false, reason: "not_reserved" }, error: null } });
    expect(await releaseAcceptedOffer(db, { offerId: "offer-1", buyerId: buyer, reason: "buyer_cancelled" }, [])).toEqual({ ok: false, code: "not_reserved" });
  });
});

describe("accepted offer: the timed release", () => {
  it("does nothing at all until the switch-on time is set", async () => {
    const { db, rpcCalls } = fakeDb({});
    expect(await expireDueAcceptedOffers(db, { setting: null, stripes: [] })).toEqual({ enabled: false, checked: 0, released: 0, kept: {} });
    expect(rpcCalls).toHaveLength(0);
  });
  it("releases an unpaid offer as 'expired' with no buyer named", async () => {
    const { db, rpcCalls } = fakeDb({});
    expect(await expireDueAcceptedOffers(db, { setting: START, nowMs: at("2026-12-10T10:31:00Z"), stripes: [] })).toEqual({ enabled: true, checked: 1, released: 1, kept: {} });
    expect(rpcCalls[0]).toMatchObject({ _buyer_id: null, _reason: "expired" });
  });
  it("skips an offer that has been paid", async () => {
    const { db, rpcCalls } = fakeDb({ orders: [{ id: "order-1", payment_status: "paid", stripe_payment_intent_id: "pi_1" }] });
    expect(await expireDueAcceptedOffers(db, { setting: START, nowMs: at("2026-12-10T10:31:00Z"), stripes: [] })).toMatchObject({ checked: 0, released: 0 });
    expect(rpcCalls).toHaveLength(0);
  });
  it("keeps the offer and reports why when a payment is in progress", async () => {
    const { db } = fakeDb({});
    const { stripe } = fakeStripe([{ id: "cs_1", status: "complete", payment_status: "unpaid", metadata: { order_ids: "order-1" } }]);
    expect(await expireDueAcceptedOffers(db, { setting: START, nowMs: at("2026-12-10T10:31:00Z"), stripes: [stripe] })).toEqual({ enabled: true, checked: 1, released: 0, kept: { payment_processing: 1 } });
  });
});
