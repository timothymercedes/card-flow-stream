import { z } from "zod";
import { validateListingPhotos } from "@/lib/listingPhotos";

/** PB Store sells trading cards and related collectibles at fixed prices only. */
export const PB_STORE_CATEGORIES = ["pokemon", "sports", "one_piece", "yugioh", "mtg", "lorcana", "sealed", "supplies", "other_tcg"] as const;
export const PB_STORE_CONDITIONS = ["NM", "LP", "MP", "Damaged"] as const;
export const PB_STORE_LISTING_DAYS = 365;

export const pbStoreProductSchema = z.object({
  title: z.string().trim().min(3, "Add a product name").max(140),
  description: z.string().trim().min(10, "Add a short description").max(4000),
  category: z.enum(PB_STORE_CATEGORIES),
  condition: z.enum(PB_STORE_CONDITIONS),
  price: z.number().finite().gt(0, "Set a price above $0").max(100000),
  quantity: z.number().int().min(1, "Quantity must be at least 1").max(10000),
  shippingPrice: z.number().finite().min(0).max(1000),
  photos: z.array(z.string()),
}).superRefine((v, ctx) => {
  const err = validateListingPhotos(v.photos);
  if (err) ctx.addIssue({ code: "custom", path: ["photos"], message: err });
});
export type PbStoreProductInput = z.infer<typeof pbStoreProductSchema>;

/** The listing row a PB Store product becomes: Buy Now only — never auctions, offers or trades. */
export function pbStoreListingRow(input: PbStoreProductInput, sellerId: string, now = new Date()) {
  return {
    seller_id: sellerId,
    channel: "pb_store",
    department: "collectibles",
    category: input.category,
    condition: input.condition,
    title: input.title,
    description: input.description,
    image_url: input.photos[0] ?? null,
    back_image_url: input.photos[1] ?? null,
    product_details: { condition: input.condition, photos: input.photos },
    listing_type: "buy_now",
    is_auction: false,
    accepts_offers: false,
    accepts_trades: false,
    price: input.price,
    buy_now_price: input.price,
    quantity: input.quantity,
    shipping_price: input.shippingPrice,
    visibility: "public",
    is_demo: false,
    expires_at: new Date(now.getTime() + PB_STORE_LISTING_DAYS * 86400000).toISOString(),
  };
}
