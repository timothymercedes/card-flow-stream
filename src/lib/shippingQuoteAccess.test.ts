import { describe, expect, it } from "vitest";
import { listingAllowsQuote, minimalQuoteOrigin, quoteContextSchema, resolveQuoteSellerId, sellerAuthorizesQuotes } from "./shippingQuoteAccess";

const buyer = "11111111-1111-4111-8111-111111111111";
const seller = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
const L = "44444444-4444-4444-8444-444444444444";
const now = Date.parse("2026-11-29T12:00:00Z");
const listing = { id: L, seller_id: seller, visibility: "public", expires_at: "2026-12-30T00:00:00Z", closed_at: null, is_demo: false, auction_status: "active" };

describe("shipping quote seller derivation", () => {
  it("rejects a caller-chosen sellerId input", () => {
    expect(quoteContextSchema.safeParse({ kind: "seller", sellerId: seller }).success).toBe(false);
  });
  it("allows a public active listing and derives its seller", () => {
    expect(resolveQuoteSellerId({ kind: "listing", listingId: L }, buyer, { listing }, now)).toBe(seller);
  });
  it.each([
    ["draft", { auction_status: "draft" }], ["private", { visibility: "private" }], ["closed", { closed_at: "2026-11-01T00:00:00Z" }],
    ["expired", { expires_at: "2026-11-01T00:00:00Z" }], ["demo", { is_demo: true }],
  ])("denies a %s listing", (_n, patch) => {
    expect(listingAllowsQuote({ ...listing, ...patch }, buyer, now)).toBe(false);
  });
  it("denies quoting your own listing through the listing path", () => {
    expect(resolveQuoteSellerId({ kind: "listing", listingId: L }, seller, { listing }, now)).toBeNull();
  });
  it("denies a listing row that does not match the requested id", () => {
    expect(resolveQuoteSellerId({ kind: "listing", listingId: other }, buyer, { listing }, now)).toBeNull();
  });
  it("allows the buyer's own orders from one seller", () => {
    const orders = [{ id: L, buyer_id: buyer, seller_id: seller }];
    expect(resolveQuoteSellerId({ kind: "orders", orderIds: [L] }, buyer, { orders })).toBe(seller);
  });
  it("denies another buyer's orders, missing orders and mixed sellers", () => {
    expect(resolveQuoteSellerId({ kind: "orders", orderIds: [L] }, other, { orders: [{ id: L, buyer_id: buyer, seller_id: seller }] })).toBeNull();
    expect(resolveQuoteSellerId({ kind: "orders", orderIds: [L, other] }, buyer, { orders: [{ id: L, buyer_id: buyer, seller_id: seller }] })).toBeNull();
    expect(resolveQuoteSellerId({ kind: "orders", orderIds: [L, other] }, buyer, { orders: [{ id: L, buyer_id: buyer, seller_id: seller }, { id: other, buyer_id: buyer, seller_id: buyer }] })).toBeNull();
  });
  it("self preview resolves only to the caller", () => {
    expect(resolveQuoteSellerId({ kind: "self" }, seller, {})).toBe(seller);
    expect(sellerAuthorizesQuotes({ id: other, is_seller: true, seller_status: "approved" }, { kind: "self" }, seller)).toBe(false);
  });
  it("requires an approved seller for buyer quotes", () => {
    const ctx = { kind: "listing" as const, listingId: L };
    expect(sellerAuthorizesQuotes({ id: seller, is_seller: true, seller_status: "approved" }, ctx, buyer)).toBe(true);
    expect(sellerAuthorizesQuotes({ id: seller, is_seller: true, seller_status: "pending" }, ctx, buyer)).toBe(false);
    expect(sellerAuthorizesQuotes({ id: seller, is_seller: false, seller_status: "approved" }, ctx, buyer)).toBe(false);
  });
  it("never sends the street or seller name to the carrier", () => {
    const origin = minimalQuoteOrigin({ address_city: "Austin", address_state: "TX", address_zip: "78701", ...{ address_line1: "1 Secret St", full_name: "Jane Doe" } } as never, "US");
    expect(JSON.stringify(origin)).not.toContain("Secret");
    expect(JSON.stringify(origin)).not.toContain("Jane");
    expect(origin.zip).toBe("78701");
  });
});
