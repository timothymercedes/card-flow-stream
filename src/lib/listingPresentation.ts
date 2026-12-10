import { supabase } from '@/integrations/supabase/client';
import { listingGallery, sellerPhotosOnly } from '@/lib/listingPhotos';

export const AI_PRESENTATION_LABEL = 'AI presentation · not an item photo';

export type ListingWithPresentation = {
  id: string;
  image_url?: string | null;
  back_image_url?: string | null;
  product_details?: unknown;
  presentation_image_url?: string | null;
};

/** A cover never replaces or relaxes the two-authentic-photo rule for a transaction listing. */
export function presentationCover(listing: ListingWithPresentation): { url: string; label: string } | null {
  const url = listing.presentation_image_url;
  if (!url || !/^https:\/\//i.test(url)) return null;
  if (sellerPhotosOnly(listingGallery(listing)).length < 2) return null;
  return { url, label: AI_PRESENTATION_LABEL };
}

/** Real photos remain first and unchanged; the presentation cover is a separate final gallery entry. */
export function galleryWithPresentation(listing: ListingWithPresentation): { entries: string[]; realCount: number; coverIndex: number | null } {
  const real = listingGallery(listing);
  const cover = presentationCover(listing);
  return cover && !real.includes(cover.url)
    ? { entries: [...real, cover.url], realCount: real.length, coverIndex: real.length }
    : { entries: real, realCount: real.length, coverIndex: null };
}

export function presentationMap(rows: Array<{ listing_id?: unknown; image_url?: unknown }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (typeof row.listing_id === 'string' && typeof row.image_url === 'string' && /^https:\/\//i.test(row.image_url)) out[row.listing_id] = row.image_url;
  }
  return out;
}

export function mergePresentationCovers<T extends { id: string }>(items: T[], covers: Record<string, string>): Array<T & { presentation_image_url?: string }> {
  return items.map(item => covers[item.id] ? { ...item, presentation_image_url: covers[item.id] } : item);
}

/** Optional enhancement: a refused cover read never removes or blocks the underlying listings. */
export async function readPresentationCovers(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean).slice(0, 60);
  if (!unique.length) return {};
  const { data, error } = await (supabase.rpc as any)('public_listing_presentation', { _listing_ids: unique });
  if (error) throw error;
  return presentationMap((data ?? []) as Array<{ listing_id?: unknown; image_url?: unknown }>);
}

export async function withPresentationCovers<T extends { id: string }>(items: T[]): Promise<Array<T & { presentation_image_url?: string }>> {
  try { return mergePresentationCovers(items, await readPresentationCovers(items.map(i => i.id))); }
  catch { return items; }
}
