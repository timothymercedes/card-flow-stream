import { describe, expect, it } from "vitest";
import { cartProductInfo, sellerRating } from "./cartProductInfo";

const order = { id: "o1", title: "Dark Dugtrio", item_image_url: "https://x.test/a.jpg", listing_id: "l1", seller_id: "s1", amount: 2.8, shipping_amount: 0.8, quantity: 1 };
const listing = { id: "l1", title: "Dark Dugtrio", description: "Holo, clean", condition: "NM", category: "Pokémon", price: 94.33, image_url: "https://x.test/a.jpg", back_image_url: "https://x.test/b.jpg", product_details: { photos: ["https://x.test/1.jpg", "https://x.test/2.jpg"], grading_company: "PSA", grade: "9" } };

describe("cart product details", () => {
  it("shows the accepted offer as what the buyer pays and the listing price only for reference", () => {
    const info = cartProductInfo(order, listing, { offerCents: 200, listPriceCents: 9433 });
    expect(info.payCents).toBe(200);
    expect(info.acceptedOfferCents).toBe(200);
    expect(info.listedCents).toBe(9433);
    expect(info.shippingCents).toBe(80);
  });
  it("uses the listing's own photos, description, condition and grading", () => {
    const info = cartProductInfo(order, listing);
    expect(info.photos).toEqual(["https://x.test/1.jpg", "https://x.test/2.jpg"]);
    expect(info.description).toBe("Holo, clean");
    expect(info.condition).toBe("NM");
    expect(info.grading).toEqual({ company: "PSA", grade: "9", cert: null });
    expect(info.acceptedOfferCents).toBeNull();
    expect(info.limited).toBe(false);
  });
  it("falls back to the order's own picture and title when the listing can't be read", () => {
    const info = cartProductInfo(order, null);
    expect(info.limited).toBe(true);
    expect(info.photos).toEqual(["https://x.test/a.jpg"]);
    expect(info.title).toBe("Dark Dugtrio");
    expect(info.listedCents).toBeNull();
  });
  it("marks live-show items", () => {
    expect(cartProductInfo({ ...order, stream_id: "st" }, null).source).toBe("live");
  });
  it("gives no rating rather than zero when a seller has no reviews", () => {
    expect(sellerRating([])).toBeNull();
    expect(sellerRating([{ rating: 5 }, { rating: 4 }, { rating: null }])).toEqual({ average: 4.5, count: 2 });
  });
});
