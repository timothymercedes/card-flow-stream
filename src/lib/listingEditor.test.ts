import { describe, expect, it } from "vitest";
import { emptyListingForm, formFromListing, listingInsertRow, listingLocks, listingUpdateRow, savedProductDetails, savedShippingPrice, validateListingForm, type ListingRow } from "./listingEditor";

const P = ["https://x.supabase.co/storage/v1/object/public/listing-images/a.jpg", "https://x.supabase.co/storage/v1/object/public/listing-images/b.jpg"];
const ready = () => ({ ...emptyListingForm(), title: "Dragonite", desc: "Fossil holo", photos: P, buyNowPrice: "107.48" });
const ctx = { mode: "create" as const, pickupOpen: false, pickupPlaceIds: [] as string[] };
const row = (over: Partial<ListingRow> = {}): ListingRow => ({
  id: "l1", title: "Dragonite", description: "Fossil holo", image_url: P[0]!, back_image_url: P[1]!, price: 107.48, buy_now_price: 107.48, current_bid: null, starting_bid: null,
  reserve_price: null, listing_type: "buy_now", is_auction: false, accepts_offers: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), auction_ends_at: null,
  auction_status: "active", visibility: "public", quantity: 1, sold_count: 0, shipping_price: 0, category: "Pokémon", condition: "MP", department: "collectibles",
  product_details: { photos: P as unknown as string, card_shipping: "standard", shipping_mode: "carrier" }, tcg_set: "Fossil", tcg_number: "4/62", tcg_year: "1999", ...over,
});

describe("listing editor rules", () => {
  it("a complete listing passes; each missing part names its section", () => {
    expect(validateListingForm(ready(), ctx)).toBeNull();
    expect(validateListingForm({ ...ready(), title: " " }, ctx)?.section).toBe("details");
    expect(validateListingForm({ ...ready(), photos: [P[0]!] }, ctx)?.section).toBe("photos");
    expect(validateListingForm({ ...ready(), buyNowPrice: "0" }, ctx)?.section).toBe("pricing");
    expect(validateListingForm({ ...ready(), buyNow: false }, ctx)?.message).toBe("Pick at least one way to sell");
  });

  it("a draft only needs a title", () => {
    expect(validateListingForm({ ...emptyListingForm(), title: "Later" }, { ...ctx, draft: true })).toBeNull();
    expect(validateListingForm(emptyListingForm(), { ...ctx, draft: true })?.message).toBe("Add a title");
  });

  it("local pickup can't be chosen until it is open and a saved place is picked", () => {
    expect(validateListingForm({ ...ready(), fulfillment: "pickup" }, ctx)?.section).toBe("delivery");
    expect(validateListingForm({ ...ready(), fulfillment: "both", pickupPlaceId: "p1" }, { ...ctx, pickupOpen: true, pickupPlaceIds: ["p2"] })?.message).toBe("Choose one of your saved pickup places");
    expect(validateListingForm({ ...ready(), fulfillment: "both", pickupPlaceId: "p1" }, { ...ctx, pickupOpen: true, pickupPlaceIds: ["p1"] })).toBeNull();
  });

  it("more than one in stock works with Buy Now only", () => {
    expect(validateListingForm({ ...ready(), stock: "3", offers: true }, ctx)?.section).toBe("pricing");
    expect(validateListingForm({ ...ready(), stock: "3" }, ctx)).toBeNull();
  });

  it("a typed shipping amount never applies to a single card, carrier rate or free shipping", () => {
    const f = { ...ready(), shippingPrice: "9.99", shipMode: "flat" as const };
    expect(savedShippingPrice(f, true)).toBe(0);
    expect(savedShippingPrice({ ...f, shipMode: "carrier" }, false)).toBe(0);
    expect(savedShippingPrice({ ...f, shipMode: "free" }, false)).toBe(0);
    expect(savedShippingPrice(f, false)).toBe(9.99);
    expect(savedProductDetails(f, true)["card_shipping"]).toBe("standard");
  });

  it("a new listing starts hidden with the chosen length", () => {
    const now = Date.UTC(2026, 11, 11);
    const r = listingInsertRow({ ...ready(), durationDays: "7" }, "u1", true, now);
    expect(r.visibility).toBe("draft");
    expect(r.expires_at).toBe(new Date(now + 7 * 86_400_000).toISOString());
    expect(r.price).toBe(107.48);
    expect(r.shipping_price).toBe(0);
  });

  it("reads an existing listing, including a category saved by its display name", () => {
    const f = formFromListing(row());
    expect(f.category).toBe("pokemon");
    expect(f.photos).toEqual(P);
    expect(f.buyNow && f.offers && !f.auction).toBe(true);
    expect(f.buyNowPrice).toBe("107.48");
  });

  it("once bidding has started, price, selling methods and auction terms are not written", () => {
    const original = row({ is_auction: true, listing_type: "auction", starting_bid: 5, current_bid: 9, top_bidder_id: "b1", auction_ends_at: new Date(Date.now() + 3_600_000).toISOString(), price: null, buy_now_price: null });
    const locks = listingLocks(original);
    expect(locks.hasBids).toBe(true);
    const u = listingUpdateRow({ ...formFromListing(original), title: "Dragonite holo", auction: false, buyNow: true, buyNowPrice: "1" }, original, true, locks);
    expect(u["title"]).toBe("Dragonite holo");
    for (const k of ["price", "buy_now_price", "is_auction", "listing_type", "starting_bid", "current_bid", "reserve_price", "auction_ends_at", "quantity", "accepts_offers"]) expect(k in u, k).toBe(false);
  });

  it("a sold or reserved listing can't be edited, and stock never goes below what sold", () => {
    const reserved = row({ closed_at: new Date().toISOString(), closed_by: "offer" });
    expect(listingLocks(reserved).closed).toBe(true);
    expect(validateListingForm(formFromListing(reserved), { ...ctx, mode: "edit", locks: listingLocks(reserved) })?.message).toMatch(/can't be changed/);
    const multi = row({ quantity: 5, sold_count: 3, accepts_offers: false });
    const locks = listingLocks(multi);
    expect(validateListingForm({ ...formFromListing(multi), stock: "2" }, { ...ctx, mode: "edit", locks })?.message).toBe("Stock can't be lower than the 3 already sold");
  });

  it("keeps one grading record", () => {
    const f = { ...ready(), productDetails: { grade: "9", grading_company: "typed" }, certificate: { grader: "CGC" as const, cert: "" } };
    expect(savedProductDetails(f, true)["grading_company"]).toBe("CGC");
    expect(savedProductDetails({ ...f, productDetails: {} }, true)["grading_company"]).toBeUndefined();
  });
});
