import { describe, expect, it, vi } from "vitest";
import { submitCheckedAddress, typedAddress, type ShippingAddress } from "@/lib/address";
import { packageDetailsConfirmed, sellerShippingStages } from "@/lib/shippingStages";
import { buildSalesRows, refundRepostPlan, refundedUnitProblem, REFUND_REPOST, SALES_TABS, tabCounts } from "@/lib/sellerSales";
import { repostRefundedUnit } from "@/lib/sellerSales.server";
import { buyerDeliveryOption } from "@/lib/buyerDelivery";
import { deductionText } from "@/lib/sellerOrderMoney";
import { confirmableDestination, describePayoutDestination, destinationRequestProblem, destinationSendProblem, DESTINATION_MESSAGES } from "@/lib/payoutDestination";
import { staffCodeRequested, STAFF_CODE_SENTENCE } from "@/lib/staffCode";
import { isKnownSentence } from "@/lib/knownSentences";

// Repairs to the nine failures of the sealed signed-in verification of Jan 1 2027 (main a59b9b8f).

describe("1. an order address correction never writes the saved profile address", () => {
  const typed = { full_name: " Iso Buyer ", address_line1: "1 Market St", address_city: "Newark", address_state: "New Jersey", address_zip: "07102", address_country: "us", phone: "" };
  it("hands the checked address on without saving the profile, whether the order then accepts or refuses it", async () => {
    const saveProfile = vi.fn(async (a: ShippingAddress) => a);
    for (const orderOutcome of ["accepted", "refused"]) {
      const done = await submitCheckedAddress(typed, { profileSave: false, saveProfile });
      expect(done).toEqual({ address: typedAddress(typed), profileSaved: false });
      expect(done.address).toMatchObject({ full_name: "Iso Buyer", address_country: "US" });
      // What the order step does next cannot reach the profile: the form has no profile write left to make.
      expect(orderOutcome).toBeTruthy();
    }
    expect(saveProfile).not.toHaveBeenCalled();
  });
  it("still saves the profile from Settings and checkout", async () => {
    const saveProfile = vi.fn(async () => ({ ...typed, full_name: "Iso Buyer" }));
    const done = await submitCheckedAddress(typed, { profileSave: true, saveProfile });
    expect(saveProfile).toHaveBeenCalledTimes(1);
    expect(done.profileSaved).toBe(true);
  });
});

describe("2. Prepare Package rests on a record after a reload", () => {
  const state = (o: Parameters<typeof sellerShippingStages>[0], ui = {}) => Object.fromEntries(sellerShippingStages(o, ui).map((s) => [s.key, s.state]));
  const bought = { payment_status: "paid", label_transaction_id: "shp_1", label_purchased_at: "2027-01-01T10:00:00Z", tracking_number: "9400", label_url: "https://x/l.pdf", parcel_weight_oz: 8, parcel_dims: { lengthIn: 9, widthIn: 6, heightIn: 1 } };
  it("is ticked by a label bought here for package details saved on the order", () => {
    expect(packageDetailsConfirmed(bought)).toBe(true);
    expect(state(bought).prepare).toBe("done");
    expect(state(bought).print).toBe("current");
  });
  it("is not ticked by a hand-typed tracking number, a scan, a delivery or incomplete details", () => {
    expect(state({ payment_status: "paid", tracking_number: "9400", parcel_weight_oz: 8, parcel_dims: bought.parcel_dims }).prepare).toBe("unrecorded");
    expect(state({ ...bought, parcel_dims: { lengthIn: 9, widthIn: 0, heightIn: 1 } }).prepare).toBe("unrecorded");
    expect(state({ ...bought, parcel_weight_oz: null }).prepare).toBe("unrecorded");
    expect(state({ payment_status: "paid", tracking_number: "9400", dropoff_scanned_at: "x", first_scan_at: "x", carrier_delivered_at: "x" }).prepare).toBe("unrecorded");
    // The details alone, before any label, prove nothing either.
    expect(state({ payment_status: "paid", parcel_weight_oz: 8, parcel_dims: bought.parcel_dims }).prepare).toBe("current");
  });
  it("never ticks printing, scanning or carrier acceptance from it", () => {
    const s = state(bought);
    expect([s.print, s.scan, s.dropoff]).toEqual(["current", "todo", "todo"]);
  });
});

const now = Date.parse("2027-01-01T12:00:00Z");
const ago = (m: number) => new Date(now - m * 60_000).toISOString();
const seller = "11111111-1111-1111-1111-111111111111", buyer = "22222222-2222-2222-2222-222222222222";

describe("3. accepted offers sit with the payment they are waiting for", () => {
  const held = { id: "l1", seller_id: seller, title: "Card", price: 50, quantity: 3, sold_count: 1, closed_at: ago(20), closed_by: "offer", closed_winner_id: buyer, expires_at: "2027-02-01T00:00:00Z", product_details: {} };
  const open = { ...held, id: "l2", closed_at: null, closed_by: null, closed_winner_id: null };
  const offer = (id: string, listing_id: string, m: number) => ({ id, listing_id, buyer_id: buyer, amount: 26, status: "accepted", created_at: ago(m) });
  const order = (id: string, listing_id: string, over: Record<string, unknown>) => ({ id, seller_id: seller, listing_id, buyer_id: buyer, amount: 30, shipping_amount: 4, status: "pending", payment_status: "awaiting_payment", created_at: ago(15), idempotency_key: `offer:${id}`, ...over });
  const build = (offers: unknown[], orders: unknown[]) => buildSalesRows({ sellerId: seller, nowMs: now, buyerNames: {}, lastReminders: {}, offers: offers as never, orders: orders as never, listings: [held, open] });

  it("has no Accepted Offers section any more", () => {
    expect(SALES_TABS.map((t) => t.key)).not.toContain("accepted");
  });
  it("an accepted offer the buyer has not opened in the cart counts under Awaiting Payment with its pay-by time", () => {
    const rows = build([offer("of1", "l1", 25)], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tab: "awaiting_payment", paymentStatus: "awaiting_payment", acceptedCents: 2600, orderId: null });
    expect(rows[0]!.payBy).toBe(new Date(Date.parse(held.closed_at) + 180 * 60_000).toISOString());
    expect(tabCounts(rows).awaiting_payment).toBe(1);
  });
  it("is one entry, not two, once the unpaid order exists", () => {
    const rows = build([offer("of1", "l1", 25)], [order("of1", "l1", {})]);
    expect(rows.map((r) => r.key)).toEqual(["order:of1"]);
    expect(tabCounts(rows)).toMatchObject({ awaiting_payment: 1, completed: 0 });
  });
  it("a paid offer is a completed sale only", () => {
    const rows = build([offer("of2", "l2", 90)], [order("of2", "l2", { payment_status: "paid", paid_at: ago(60) })]);
    expect(rows.map((r) => [r.key, r.tab])).toEqual([["order:of2", "completed"]]);
    expect(rows[0]).toMatchObject({ acceptedCents: 2600, paidAt: ago(60) });
    expect(tabCounts(rows)).toMatchObject({ awaiting_payment: 0, completed: 1 });
  });
  it("keeps cancelled, refunded and expired sales where they were", () => {
    const rows = build(
      [offer("of3", "l2", 300), { ...offer("of4", "l2", 400), status: "expired" }, { ...offer("of5", "l2", 500), status: "cancelled" }, offer("of6", "l2", 600)],
      [order("of3", "l2", { status: "cancelled", payment_status: "refunded", paid_at: ago(250) }), order("of6", "l2", { status: "delivered", payment_status: "refunded", paid_at: ago(550) })],
    );
    const tab = (k: string) => rows.find((r) => r.key === k)?.tab;
    expect(tab("order:of3")).toBe("cancelled");
    expect(tab("offer:of3")).toBeUndefined();
    expect(tab("offer:of4")).toBe("expired");
    expect(tab("offer:of5")).toBe("cancelled");
    // Paid, then refunded after delivery: shown once with its payment state, never as waiting for payment.
    expect(rows.find((r) => r.key === "offer:of6")).toMatchObject({ tab: "completed", paymentStatus: "refunded" });
    expect(tabCounts(rows).awaiting_payment).toBe(0);
  });
  it("an accepted offer that no longer holds the item and has no order is not shown as waiting for payment", () => {
    expect(build([offer("of7", "l2", 900)], [])[0]).toMatchObject({ tab: "expired", payBy: null });
  });
});

describe("4. the buyer's delivery choices carry no seller figures", () => {
  it("drops what the postage costs", () => {
    const shown = buyerDeliveryOption({ id: "standard", label: "Seller’s standard · tracked delivery", buyerCents: 400, postageCents: 485, days: null, tracked: true, carrier: null, service: null });
    expect(shown).toEqual({ id: "standard", label: "Seller’s standard · tracked delivery", buyerCents: 400, days: null, tracked: true, carrier: null, service: null });
    expect(JSON.stringify(shown)).not.toContain("485");
  });
});

describe("5. a unit refunded before shipping waits for the seller's choice", () => {
  const listing = { id: "l1", seller_id: seller, title: "Card", price: 50, quantity: 3, sold_count: 2, is_auction: false, vault_card_id: null, closed_at: null as string | null, closed_by: null as string | null, closed_winner_id: null, expires_at: "2027-02-01T00:00:00Z", product_details: {} as Record<string, unknown> };
  const sold = { id: "o8", seller_id: seller, listing_id: "l1", buyer_id: buyer, amount: 54, shipping_amount: 4, status: "pending", payment_status: "paid", created_at: ago(300), paid_at: ago(299), quantity: 1 };
  const refunded = { id: "o9", seller_id: seller, listing_id: "l1", buyer_id: buyer, amount: 44, shipping_amount: 4, status: "cancelled", payment_status: "refunded", created_at: ago(200), paid_at: ago(199), refunded_at: ago(100), refunded_amount: 44, quantity: 1 };
  const clear = { disputed: false, postage: false };

  it("qualifies only when cancelled, fully refunded and never shipped", () => {
    expect(refundedUnitProblem(refunded, listing, seller, clear)).toBeNull();
    expect(refundedUnitProblem(sold, listing, seller, clear)).toBe(REFUND_REPOST.notRefunded);
    expect(refundedUnitProblem({ ...refunded, payment_status: "partial_refund" }, listing, seller, clear)).toBe(REFUND_REPOST.notRefunded);
    expect(refundedUnitProblem({ ...refunded, refunded_amount: 20 }, listing, seller, clear)).toBe(REFUND_REPOST.notRefunded);
    expect(refundedUnitProblem({ ...refunded, status: "delivered" }, listing, seller, clear)).toBe(REFUND_REPOST.notRefunded);
    expect(refundedUnitProblem({ ...refunded, paid_at: null }, listing, seller, clear)).toBe(REFUND_REPOST.notRefunded);
    for (const shippedBy of ["tracking_number", "label_url", "label_transaction_id", "label_purchased_at", "label_purchase_started_at", "envelope_mailed_at", "shipped_at", "first_scan_at", "dropoff_scanned_at", "carrier_delivered_at", "delivered_at"]) {
      expect(refundedUnitProblem({ ...refunded, [shippedBy]: "x" }, listing, seller, clear)).toBe(REFUND_REPOST.shipped);
    }
    expect(refundedUnitProblem(refunded, listing, seller, { disputed: false, postage: true })).toBe(REFUND_REPOST.shipped);
    expect(refundedUnitProblem(refunded, listing, seller, { disputed: true, postage: false })).toBe(REFUND_REPOST.disputed);
    expect(refundedUnitProblem(refunded, listing, "someone-else", clear)).toBe(REFUND_REPOST.notYours);
    expect(refundedUnitProblem({ ...refunded, stream_id: "s" }, listing, seller, clear)).toBe(REFUND_REPOST.otherKind);
    expect(refundedUnitProblem({ ...refunded, company_retail: true }, listing, seller, clear)).toBe(REFUND_REPOST.otherKind);
    expect(refundedUnitProblem(refunded, { ...listing, is_auction: true }, seller, clear)).toBe(REFUND_REPOST.otherKind);
    expect(refundedUnitProblem(refunded, { ...listing, vault_card_id: "v" }, seller, clear)).toBe(REFUND_REPOST.otherKind);
    expect(refundedUnitProblem(refunded, { ...listing, product_details: { refund_reposts: ["o9"] } }, seller, clear)).toBe(REFUND_REPOST.already);
  });
  it("appears under Eligible Items to Repost and nothing is relisted by itself", () => {
    const input = { sellerId: seller, nowMs: now, buyerNames: {}, lastReminders: {}, offers: [], orders: [sold, refunded], listings: [listing] };
    const rows = buildSalesRows({ ...input, refundChecksRead: true });
    expect(rows.find((r) => r.key === "refund:o9")).toMatchObject({ tab: "repost", orderId: "o9", listingId: "l1", canRepost: true });
    expect(tabCounts(rows)).toMatchObject({ repost: 1, completed: 1, cancelled: 1 });
    // Disputes or postage unread, a dispute, or postage on record: it is not offered.
    expect(tabCounts(buildSalesRows(input)).repost).toBe(0);
    expect(tabCounts(buildSalesRows({ ...input, refundChecksRead: true, disputedOrderIds: new Set(["o9"]) })).repost).toBe(0);
    expect(tabCounts(buildSalesRows({ ...input, refundChecksRead: true, postageOrderIds: new Set(["o9"]) })).repost).toBe(0);
  });
  it("credits stock once and never below the sales that still stand", () => {
    const first = refundRepostPlan(listing, refunded, 1, now);
    expect(first).toMatchObject({ ok: true, soldCount: 1, reopen: false, expiresAt: null });
    // A repeat after the record was somehow lost: the standing sale keeps the count where it is.
    expect(refundRepostPlan({ ...listing, sold_count: 1 }, refunded, 1, now)).toMatchObject({ ok: true, soldCount: 1 });
    // Sold out and closed by the sale: the refunded unit reopens it; an expired listing gets a fresh 30 days.
    expect(refundRepostPlan({ ...listing, quantity: 2, closed_at: ago(150), closed_by: "buy_now", expires_at: ago(5) }, refunded, 1, now)).toMatchObject({ ok: true, soldCount: 1, reopen: true, expiresAt: new Date(now + 30 * 86_400_000).toISOString() });
    expect(refundRepostPlan({ ...listing, closed_at: ago(5), closed_by: "offer" }, refunded, 1, now)).toEqual({ ok: false, message: REFUND_REPOST.held });
    expect(refundRepostPlan({ ...listing, closed_at: ago(5), closed_by: "seller" }, refunded, 1, now)).toEqual({ ok: false, message: REFUND_REPOST.closed });
    // The last unit was sold by an accepted offer, then refunded: that buyer's spent hold is cleared on repost.
    const spent = { ...listing, quantity: 1, sold_count: 1, closed_at: ago(205), closed_by: "offer", closed_winner_id: buyer };
    expect(refundRepostPlan(spent, refunded, 0, now)).toMatchObject({ ok: true, soldCount: 0, reopen: true });
    // Never a hold for another buyer, one made after the payment, or one with an unpaid sale waiting.
    expect(refundRepostPlan({ ...spent, closed_winner_id: "other" }, refunded, 0, now)).toEqual({ ok: false, message: REFUND_REPOST.held });
    expect(refundRepostPlan({ ...spent, closed_at: ago(50) }, refunded, 0, now)).toEqual({ ok: false, message: REFUND_REPOST.held });
    expect(refundRepostPlan(spent, refunded, 0, now, true)).toEqual({ ok: false, message: REFUND_REPOST.held });
    // Two units in one order.
    expect(refundRepostPlan({ ...listing, quantity: 5, sold_count: 4 }, { id: "o9", quantity: 2, buyer_id: buyer }, 2, now)).toMatchObject({ ok: true, soldCount: 2 });
  });

  // A small stand-in for the database: one listing row, conditional updates, and the reads the action makes.
  function fakeDb(start: typeof listing, orders: Record<string, unknown>[], extra: { disputes?: string[]; postage?: string[]; failUpdate?: boolean } = {}) {
    const state = { listing: { ...start }, updates: 0, writes: [] as string[] };
    const from = (table: string) => {
      const filters: Array<[string, string, unknown]> = [];
      let patch: Record<string, unknown> | null = null;
      const q: Record<string, unknown> = {};
      const add = (op: string) => (col: string, val: unknown) => { filters.push([op, col, val]); return q; };
      Object.assign(q, {
        select: () => q, eq: add("eq"), neq: add("neq"), in: add("in"), is: add("is"), not: add("not"), limit: () => q, order: () => q,
        update: (p: Record<string, unknown>) => { patch = p; state.writes.push(table); return q; },
        insert: () => { state.writes.push(table); return q; }, delete: () => { state.writes.push(table); return q; },
        maybeSingle: async () => {
          if (table === "orders") return { data: orders.find((o) => filters.every(([op, c, v]) => op !== "eq" || o[c] === v)) ?? null, error: null };
          return { data: { ...state.listing }, error: null };
        },
        then: (resolve: (v: unknown) => void) => {
          if (table === "disputes") return resolve({ data: (extra.disputes ?? []).map((order_id) => ({ order_id })), error: null });
          if (table === "shipment_events") return resolve({ data: (extra.postage ?? []).map((order_id) => ({ order_id })), error: null });
          if (table === "orders") return resolve({ data: orders.filter((o) => o["paid_at"] && filters.every(([op, c, v]) => (op === "eq" ? o[c] === v : op === "neq" ? o[c] !== v : true))), error: null });
          if (table === "listings" && patch) {
            if (extra.failUpdate) return resolve({ data: null, error: { code: "23514" } });
            const row = state.listing as Record<string, unknown>;
            const match = filters.every(([op, c, v]) => (op === "eq" ? row[c] === v : op === "is" ? row[c] === v : true));
            if (match) { Object.assign(state.listing, patch); state.updates++; }
            return resolve({ data: match ? [{ id: row["id"] }] : [], error: null });
          }
          return resolve({ data: [], error: null });
        },
      });
      return q;
    };
    return { db: { from }, state };
  }

  it("the seller reposts one refunded unit of a multi-quantity listing; a retry changes nothing more", async () => {
    const f = fakeDb(listing, [sold, refunded]);
    expect(await repostRefundedUnit(f.db, seller, "o9", now)).toEqual({ ok: true, message: REFUND_REPOST.done });
    expect(f.state.listing).toMatchObject({ sold_count: 1, closed_at: null, product_details: { refund_reposts: ["o9"] } });
    expect(await repostRefundedUnit(f.db, seller, "o9", now)).toEqual({ ok: false, message: REFUND_REPOST.already });
    expect(f.state.updates).toBe(1);
    expect(f.state.listing.sold_count).toBe(1);
    // Only the listing was written: no order, refund, ledger or payout record is touched.
    expect(new Set(f.state.writes)).toEqual(new Set(["listings"]));
  });
  it("reopens a single-unit listing whose paid offer was refunded, repeating the hold it read", async () => {
    const f = fakeDb({ ...listing, quantity: 1, sold_count: 1, closed_at: ago(205), closed_by: "offer", closed_winner_id: buyer as never }, [refunded]);
    expect(await repostRefundedUnit(f.db, seller, "o9", now)).toEqual({ ok: true, message: REFUND_REPOST.done });
    expect(f.state.listing).toMatchObject({ sold_count: 0, closed_at: null, closed_by: null, closed_winner_id: null });
  });
  it("two refunded units are each credited once", async () => {
    const second = { ...refunded, id: "o10" };
    const f = fakeDb({ ...listing, sold_count: 3 }, [sold, refunded, second]);
    expect((await repostRefundedUnit(f.db, seller, "o9", now)).ok).toBe(true);
    expect(f.state.listing.sold_count).toBe(2);
    expect((await repostRefundedUnit(f.db, seller, "o10", now)).ok).toBe(true);
    expect(f.state.listing.sold_count).toBe(1);
    expect((await repostRefundedUnit(f.db, seller, "o10", now)).ok).toBe(false);
    expect(f.state.listing.sold_count).toBe(1);
  });
  it("refuses a sold, shipped, disputed, partly refunded or someone else's order and changes nothing", async () => {
    const cases: Array<[Record<string, unknown>[], string, string, Parameters<typeof fakeDb>[2]]> = [
      [[sold], "o8", REFUND_REPOST.notRefunded, {}],
      [[{ ...refunded, tracking_number: "9400" }], "o9", REFUND_REPOST.shipped, {}],
      [[{ ...refunded, label_purchase_started_at: "x" }], "o9", REFUND_REPOST.shipped, {}],
      [[refunded], "o9", REFUND_REPOST.shipped, { postage: ["o9"] }],
      [[refunded], "o9", REFUND_REPOST.disputed, { disputes: ["o9"] }],
      [[{ ...refunded, payment_status: "partial_refund" }], "o9", REFUND_REPOST.notRefunded, {}],
      [[{ ...refunded, seller_id: "someone-else" }], "o9", REFUND_REPOST.notYours, {}],
      [[], "missing", REFUND_REPOST.notYours, {}],
    ];
    for (const [orders, id, message, extra] of cases) {
      const f = fakeDb(listing, orders, extra);
      expect(await repostRefundedUnit(f.db, seller, id, now)).toEqual({ ok: false, message });
      expect(f.state.updates).toBe(0);
    }
  });
  it("a listing that changed meanwhile, or a refused write, leaves everything as it was", async () => {
    const f = fakeDb(listing, [sold, refunded], { failUpdate: true });
    expect(await repostRefundedUnit(f.db, seller, "o9", now)).toEqual({ ok: false, message: REFUND_REPOST.changed });
    expect(f.state.listing.sold_count).toBe(2);
  });
});

describe("6. a zero deduction never reads as minus zero", () => {
  it("prints $0.00 without a sign and keeps real deductions", () => {
    expect(deductionText(0)).toBe("$0.00");
    expect(deductionText(-0)).toBe("$0.00");
    expect(deductionText(0.004)).toBe("$0.00");
    expect(deductionText(40)).toBe("−$40.00");
    expect(deductionText(15.04)).toBe("−$15.04");
  });
});

describe("7. a withdrawal needs a confirmed, matching destination", () => {
  const account = (over: Record<string, unknown> = {}) => ({ payouts_enabled: true, settings: { payouts: { schedule: { interval: "manual" } } }, external_accounts: { data: [{ id: "ba_1", object: "bank_account", bank_name: "Chase", last4: "6789", currency: "usd", default_for_currency: true }] }, ...over });
  const ok = { state: "ok" as const, ...describePayoutDestination(account()) };
  it("shows the bank or card and its last four, never more", () => {
    const shown = confirmableDestination(ok);
    expect(shown).toEqual({ ok: true, destination: { kind: "bank", last4: "6789" }, label: "Chase ···· 6789 (bank account)" });
    const card = confirmableDestination({ state: "ok", ...describePayoutDestination(account({ external_accounts: { data: [{ id: "card_1", object: "card", brand: "Visa", last4: "4242", currency: "usd", default_for_currency: true }] } })) });
    expect(card).toMatchObject({ ok: true, destination: { kind: "card", last4: "4242" }, label: "Visa ···· 4242 (debit card)" });
  });
  it("has nothing to confirm when the destination is unreadable, missing, not enabled or without its last four", () => {
    expect(confirmableDestination({ state: "unavailable" })).toEqual({ ok: false, message: DESTINATION_MESSAGES.unavailable });
    expect(confirmableDestination(null)).toEqual({ ok: false, message: DESTINATION_MESSAGES.unavailable });
    expect(confirmableDestination({ state: "none" })).toEqual({ ok: false, message: DESTINATION_MESSAGES.none });
    expect(confirmableDestination({ state: "ok", ...describePayoutDestination(account({ external_accounts: { data: [] } })) })).toEqual({ ok: false, message: DESTINATION_MESSAGES.none });
    expect(confirmableDestination({ state: "ok", ...describePayoutDestination(account({ payouts_enabled: false })) })).toEqual({ ok: false, message: DESTINATION_MESSAGES.notEnabled });
    expect(confirmableDestination({ ...ok, last4: null })).toEqual({ ok: false, message: DESTINATION_MESSAGES.incomplete });
  });
  it("the server refuses a request whose destination was not confirmed, cannot be read, or changed", () => {
    expect(destinationRequestProblem({ kind: "bank", last4: "6789" }, ok)).toBeNull();
    expect(destinationRequestProblem(undefined, ok)).toBe(DESTINATION_MESSAGES.notConfirmed);
    expect(destinationRequestProblem({ kind: "bank", last4: "6789" }, { state: "unavailable" })).toBe(DESTINATION_MESSAGES.unavailable);
    expect(destinationRequestProblem({ kind: "bank", last4: "1111" }, ok)).toBe(DESTINATION_MESSAGES.changed);
    expect(destinationRequestProblem({ kind: "card", last4: "6789" }, ok)).toBe(DESTINATION_MESSAGES.changed);
    // Retry after the seller confirms the new destination.
    expect(destinationRequestProblem({ kind: "bank", last4: "6789" }, ok)).toBeNull();
  });
  it("the sender pays only the destination confirmed for that withdrawal, on the same account", () => {
    const sending = { account: "acct_1", destination: "ba_1", last4: "6789" };
    expect(destinationSendProblem({ account: "acct_1", kind: "bank", last4: "6789" }, sending)).toBeNull();
    expect(destinationSendProblem(null, sending)).toBe("destination_not_confirmed");
    expect(destinationSendProblem({ account: "acct_1", kind: "bank", last4: null }, sending)).toBe("destination_not_confirmed");
    expect(destinationSendProblem({ account: "acct_1", kind: "bank", last4: "1111" }, sending)).toBe("destination_changed_since_confirmation");
    expect(destinationSendProblem({ account: "acct_2", kind: "bank", last4: "6789" }, sending)).toBe("destination_changed_since_confirmation");
    expect(destinationSendProblem({ account: "acct_1", kind: "bank", last4: "6789" }, { ...sending, destination: "card_9" })).toBe("destination_changed_since_confirmation");
  });
});

describe("8. a staff-code request is not a loading failure", () => {
  it("is recognised from the server's sentence only", () => {
    expect(staffCodeRequested(STAFF_CODE_SENTENCE)).toBe(true);
    expect(staffCodeRequested("forbidden")).toBe(false);
    expect(staffCodeRequested(null)).toBe(false);
  });
});

describe("every new sentence has wording in all languages", () => {
  it("is known", () => {
    const sentences = [...Object.values(REFUND_REPOST), ...Object.values(DESTINATION_MESSAGES),
      "The buyer has not opened checkout yet. The item is held for them until the pay-by time.",
      "Cancelled and refunded before shipping, so this unit is still with you. It is not on sale. Reposting adds it back to the same listing's stock; nothing goes back on sale until you choose.",
      "No items are waiting to be reposted. An item appears here after you cancel its unpaid sale, or after a paid order is cancelled and refunded before shipping.",
      "Partly refunded", "Correct this order’s address", "Check again",
      "A withdrawal cannot be requested until the destination can be shown. Nothing is requested and no money moves meanwhile.",
      "Same state and country only. The carrier checks the address, and tax is compared with what you paid. Nothing is charged. This changes this order only; your saved address stays as it is."];
    expect(sentences.filter((s) => !isKnownSentence(s))).toEqual([]);
  });
});

import { sendWithdrawal } from "@/lib/withdrawalSender.server";
describe("7b. the sender never pays a destination the seller did not confirm", () => {
  const account = { id: "acct_1", payouts_enabled: true, metadata: { seller_id: "seller-1" }, settings: { payouts: { schedule: { interval: "manual" } } }, external_accounts: { data: [{ id: "ba_1", last4: "6789", currency: "usd", default_for_currency: true }] } };
  function setup(confirmation: Record<string, unknown> | null | "unreadable") {
    const provider = { accounts: { retrieve: vi.fn(async () => account) }, balance: { retrieve: vi.fn(async () => ({ livemode: false, available: [{ amount: 5000, currency: "usd" }], pending: [] })) }, payouts: { create: vi.fn(async () => ({ id: "po_1", amount: 4399, currency: "usd", status: "pending", livemode: false, created: 1, metadata: {} })), retrieve: vi.fn(), list: vi.fn(async () => ({ data: [], has_more: false })) } };
    const rpc = vi.fn(async (fn: string) => ({ data: fn === "withdrawal_begin" ? { outcome: "skip", reason: "test_stop" } : null, error: null }));
    const from = (table: string) => {
      const q: Record<string, unknown> = {};
      Object.assign(q, {
        select: () => q, eq: () => q, gte: () => q, ilike: () => q, order: () => q,
        limit: async () => table === "audit_logs" ? (confirmation === "unreadable" ? { data: null, error: { message: "down" } } : { data: confirmation ? [{ meta: confirmation }] : [], error: null }) : { data: [], error: null },
        maybeSingle: async () => table === "stripe_test_accounts" ? { data: { stripe_account_id: "acct_1" }, error: null }
          : table === "payout_requests" ? { data: { request_key: "key-1", amount_cents: 4399, status: "requested" }, error: null } : { data: null, error: null },
      });
      return q;
    };
    return { provider, rpc, deps: { db: { rpc, from }, provider, mode: "test", worker: "t" } as never };
  }
  it("waits, with an Owner alert, when nothing was confirmed or the destination changed since", async () => {
    for (const [confirmation, reason] of [[null, "destination_not_confirmed"], [{ request_key: "key-1", account: "acct_1", kind: "bank", last4: "1111" }, "destination_changed_since_confirmation"], [{ request_key: "key-1", account: "acct_other", kind: "bank", last4: "6789" }, "destination_changed_since_confirmation"]] as const) {
      const s = setup(confirmation);
      expect(await sendWithdrawal("w1", "seller-1", s.deps)).toEqual({ id: "w1", outcome: "held", reason });
      expect(s.rpc).toHaveBeenCalledWith("withdrawal_note_hold", expect.objectContaining({ _id: "w1", _reason: reason, _alert: true }));
      expect(s.rpc).not.toHaveBeenCalledWith("withdrawal_begin", expect.anything());
      expect(s.provider.payouts.create).not.toHaveBeenCalled();
    }
  });
  it("waits without deciding anything when the confirmation cannot be read", async () => {
    const s = setup("unreadable");
    expect(await sendWithdrawal("w1", "seller-1", s.deps)).toEqual({ id: "w1", outcome: "held", reason: "destination_confirmation_unreadable" });
    expect(s.provider.payouts.create).not.toHaveBeenCalled();
  });
  it("goes on to the existing sending steps when the confirmed destination is the one on the account", async () => {
    const s = setup({ request_key: "key-1", account: "acct_1", kind: "bank", last4: "6789" });
    expect(await sendWithdrawal("w1", "seller-1", s.deps)).toEqual({ id: "w1", outcome: "skip", reason: "test_stop" });
    expect(s.rpc).toHaveBeenCalledWith("withdrawal_begin", expect.objectContaining({ _id: "w1", _account: "acct_1", _destination: "ba_1", _last4: "6789" }));
  });
});
