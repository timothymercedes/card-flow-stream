import { MAX_LISTING_PHOTOS, validateListingPhotos } from "@/lib/listingPhotos";
import { validateListingImage } from "@/lib/listingDisplay";

/** Live queue items are sold, so they follow the listing rule: 2–10 real photos, never AI images. */
export type VaultPhotoSource = {
  image_url?: string | null;
  back_image_url?: string | null;
  original_image_url?: string | null;
  ai_image_url?: string | null;
  image_source?: string | null;
  image_gallery?: unknown;
};

export const VAULT_PHOTO_COLUMNS = "image_url, back_image_url, original_image_url, ai_image_url, image_source, image_gallery";

const AI_OR_STOCK = /generate-card-image|images\.unsplash\.com/i;

/** Photos of a Vault card that may be used in a sale: real or official images only. */
export function realVaultPhotos(card: VaultPhotoSource): string[] {
  const gallery = Array.isArray(card.image_gallery) ? (card.image_gallery as unknown[]) : [];
  const fromGallery = gallery.flatMap((g) => {
    const e = g as { url?: unknown; type?: unknown } | null;
    return e && typeof e.url === "string" && e.type !== "ai_generated" ? [e.url] : [];
  });
  const candidates = [
    card.image_source === "ai_generated" ? null : card.image_url,
    card.back_image_url,
    card.original_image_url,
    ...fromGallery,
  ];
  const out: string[] = [];
  for (const u of candidates) {
    if (!u || u === card.ai_image_url || AI_OR_STOCK.test(u)) continue;
    if (validateListingImage(u) !== null || out.includes(u)) continue;
    out.push(u);
  }
  return out.slice(0, MAX_LISTING_PHOTOS);
}

/** Null when the photos are acceptable for a live queue item, otherwise the message to show. */
export function validateQueuePhotos(photos: string[]): string | null {
  if (photos.some((u) => AI_OR_STOCK.test(u))) return "AI images can't be used for items you sell live. Add real photos.";
  return validateListingPhotos(photos);
}

type DbError = { code?: string; message?: string } | null;
const photosColumnMissing = (e: DbError) => !!e && (e.code === "PGRST204" || e.code === "42703") && /photos/i.test(e.message || "");

/**
 * Run a queue write that includes `photos`; if the database does not have the
 * photo list yet, repeat it with the cover image only so selling keeps working.
 */
export async function writeQueueWithPhotos<T extends Record<string, unknown>>(
  rows: T[],
  write: (rows: Record<string, unknown>[]) => PromiseLike<{ error: DbError }>,
): Promise<{ error: DbError; photosSaved: boolean }> {
  const first = await write(rows);
  if (!photosColumnMissing(first.error)) return { error: first.error, photosSaved: !first.error };
  const second = await write(rows.map(({ photos: _photos, ...rest }) => rest));
  return { error: second.error, photosSaved: false };
}
