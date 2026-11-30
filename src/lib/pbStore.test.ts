import { describe, expect, it } from "vitest";
import { pbStoreProductSchema, pbStoreListingRow } from "./pbStore";

const photo = (n: number) => `https://example.com/p${n}.jpg`;
const base = { title: "Charizard ex SAR", description: "Pack fresh, sleeved since opening.", category: "pokemon" as const, condition: "NM" as const, price: 49.99, quantity: 2, shippingPrice: 4.5, photos: [photo(1), photo(2)] };

describe("PB Store products", () => {
  it("become Buy Now-only listings in the PB Store channel", () => {
    const row = pbStoreListingRow(pbStoreProductSchema.parse(base), "u1");
    expect(row).toMatchObject({ channel: "pb_store", listing_type: "buy_now", is_auction: false, accepts_offers: false, accepts_trades: false, price: 49.99, buy_now_price: 49.99 });
  });
  it("need 2 to 10 real photos", () => {
    expect(pbStoreProductSchema.safeParse({ ...base, photos: [photo(1)] }).success).toBe(false);
    expect(pbStoreProductSchema.safeParse({ ...base, photos: Array.from({ length: 11 }, (_, i) => photo(i)) }).success).toBe(false);
    expect(pbStoreProductSchema.safeParse({ ...base, photos: [photo(1), "https://x.com/ai-generated/a.png"] }).success).toBe(false);
  });
  it("need a price above zero", () => {
    expect(pbStoreProductSchema.safeParse({ ...base, price: 0 }).success).toBe(false);
  });
  it("stay listed for a year instead of the 30-day marketplace default", () => {
    const now = new Date("2026-11-30T00:00:00Z");
    expect(pbStoreListingRow(pbStoreProductSchema.parse(base), "u1", now).expires_at).toBe("2027-11-30T00:00:00.000Z");
  });
});
