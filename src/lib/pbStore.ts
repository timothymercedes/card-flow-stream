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

/** What a staff member sees and edits in PB Store management. */
export type ManagedPbStoreProduct = {
  id: string; title: string; description: string; category: string; condition: string;
  price: number; quantity: number; soldCount: number; shippingPrice: number;
  photos: string[]; archived: boolean; closed: boolean; canEdit: boolean;
};
export type PbStoreChange = { kind: "edit"; input: PbStoreProductInput } | { kind: "archive" } | { kind: "restore" };
export const PB_STORE_AUDIT_ACTION = { edit: "pb_store_product_edit", archive: "pb_store_product_archive", restore: "pb_store_product_restore" } as const;
export const PB_STORE_OTHER_STAFF = "This product was posted from another staff account. Only that account can change it until a database permission update is approved.";

type ListingBefore = { seller_id: string; channel: string | null; quantity: number | null; sold_count: number | null; visibility: string | null; closed_at: string | null; product_details: unknown };
const details = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {});

/**
 * The exact columns a PB Store change may write. Archiving hides the product from shoppers
 * (visibility private) and never deletes it; orders, sold counts, seller and channel are never touched.
 */
export function pbStorePatch(before: ListingBefore, change: PbStoreChange, userId: string, now = new Date()): Record<string, unknown> {
  if (before.channel !== "pb_store") throw new Error("That PB Store product wasn't found.");
  if (before.seller_id !== userId) throw new Error(PB_STORE_OTHER_STAFF);
  const pd = details(before.product_details);
  if (change.kind === "archive") {
    if (before.visibility !== "public") throw new Error("This product is already archived.");
    return { visibility: "private", product_details: { ...pd, archived_at: now.toISOString(), archived_by: userId } };
  }
  if (change.kind === "restore") {
    if (before.visibility === "public") throw new Error("This product is already in the store.");
    if (before.closed_at) throw new Error("A sold-out or closed product can't be put back in the store.");
    const { archived_at: _a, archived_by: _b, ...rest } = pd;
    return { visibility: "public", product_details: rest };
  }
  if (before.closed_at) throw new Error("A sold-out or closed product can't be edited.");
  const i = pbStoreProductSchema.parse(change.input);
  if (i.quantity < (before.sold_count ?? 0)) throw new Error(`Quantity can't be lower than the ${before.sold_count} already sold.`);
  return {
    title: i.title, description: i.description, category: i.category, condition: i.condition,
    price: i.price, buy_now_price: i.price, quantity: i.quantity, shipping_price: i.shippingPrice,
    image_url: i.photos[0] ?? null, back_image_url: i.photos[1] ?? null,
    product_details: { ...pd, condition: i.condition, photos: i.photos },
  };
}

/** Names of the fields that differ between two saved states, for the history list. */
export function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)).sort();
}
