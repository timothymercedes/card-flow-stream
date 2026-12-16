import type { SupabaseClient } from '@supabase/supabase-js';
import { STORE_BANNER_BUCKET, storefrontSocialUrl } from './storefrontPresentation';
import { isActiveFeaturedListing } from './storeStudio';
import { keepEligible, normalizeDraft, normalizeLook, type StoreDraft, type StoreIdentity, type StoreLook } from './storeAppearance';

type Db = SupabaseClient<any, any, any>;
export type EligibleListing = { id: string; title: string; image_url: string | null; price: number | null };
export type MyStoreDesign = {
  available: boolean; allowed: boolean; published: StoreLook | null; draft: StoreDraft | null; publishedAt: string | null; draftSavedAt: string | null;
  identity: StoreIdentity; shopName: string; username: string; listings: EligibleListing[]; imagePrefix: string;
};
const missing = (error: { code?: string; message?: string } | null) => !!error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42501' || /could not find the function|permission denied/i.test(error.message ?? ''));

export function storeImagePrefix(db: Db, owner: string) { return db.storage.from(STORE_BANNER_BUCKET).getPublicUrl(`${owner}/`).data.publicUrl; }

/** Listings that may be featured or put in a collection: the owner's own, public and still on sale. */
export async function eligibleListings(db: Db, owner: string): Promise<EligibleListing[]> {
  const now = Date.now();
  const { data, error } = await db.from('listings').select('id,title,image_url,price,buy_now_price,current_bid,starting_bid,auction_status,is_auction,listing_type,auction_ends_at')
    .eq('seller_id', owner).eq('visibility', 'public').eq('channel', 'marketplace').eq('is_demo', false).is('closed_at', null)
    .gt('expires_at', new Date(now).toISOString()).eq('auction_status', 'active').order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error('Your listings could not be read. Nothing was saved.');
  return (data ?? []).filter(row => isActiveFeaturedListing(row, now)).map(r => ({ id: r.id as string, title: String(r.title ?? ''), image_url: (r.image_url as string | null) ?? null, price: Number(r.buy_now_price ?? r.price ?? r.current_bid ?? r.starting_bid ?? 0) || null }));
}

/** Published look of one store for any visitor. A failed or unavailable read is the standard storefront. */
export async function publicStoreLook(admin: Db, sellerId: string): Promise<StoreLook | null> {
  const { data, error } = await admin.rpc('store_appearance_public', { _seller: sellerId });
  if (error) return null;
  return normalizeLook(data, storeImagePrefix(admin, sellerId));
}

export async function readMyStoreDesign(db: Db, owner: string): Promise<MyStoreDesign> {
  const imagePrefix = storeImagePrefix(db, owner);
  const [profile, mine, listings] = await Promise.all([
    db.from('profiles').select('username,shop_name,bio,social_links,featured_listing_ids,store_logo_url,banner_url,is_seller,seller_status').eq('id', owner).single(),
    db.rpc('store_appearance_mine'), eligibleListings(db, owner),
  ]);
  if (profile.error || !profile.data) throw new Error('Your store could not be read. Please try again.');
  const p = profile.data as Record<string, unknown>;
  const social: Record<string, string> = {};
  for (const [k, v] of Object.entries((p['social_links'] ?? {}) as Record<string, unknown>)) if (typeof v === 'string' && v) social[k] = v;
  const identity: StoreIdentity = { bio: String(p['bio'] ?? ''), social, featured: ((p['featured_listing_ids'] ?? []) as string[]).filter(id => listings.some(l => l.id === id)),
    logo: (p['store_logo_url'] as string | null) ?? null, banner: (p['banner_url'] as string | null) ?? null };
  const approved = p['is_seller'] === true && p['seller_status'] === 'approved';
  const base = { identity, shopName: String(p['shop_name'] ?? ''), username: String(p['username'] ?? ''), listings, imagePrefix };
  if (mine.error) {
    if (missing(mine.error)) return { ...base, available: false, allowed: approved, published: null, draft: null, publishedAt: null, draftSavedAt: null };
    throw new Error('Your store design could not be read. Please try again.');
  }
  const m = (mine.data ?? {}) as Record<string, unknown>;
  const draft = normalizeDraft(m['draft'], imagePrefix);
  return { ...base, available: true, allowed: m['allowed'] === true, published: normalizeLook(m['published'], imagePrefix),
    draft: draft ? keepEligible(draft, listings.map(l => l.id)) : null, publishedAt: (m['published_at'] as string | null) ?? null, draftSavedAt: (m['draft_saved_at'] as string | null) ?? null };
}

function refusal(error: { message?: string; code?: string }): string {
  const m = error.message ?? '';
  if (missing(error)) return 'Saving store designs is not switched on yet.';
  if (m.includes('STORE_NOT_APPROVED')) return 'Store design is available once your store is approved.';
  if (m.includes('APPEARANCE_TOO_LARGE')) return 'This design is too large to save. Shorten the text or remove a collection.';
  if (m.includes('SIGN_IN_REQUIRED')) return 'Sign in to customize your own store.';
  return 'Your store design could not be saved. Please try again.';
}

/** Saves the owner's private draft, or publishes it: store details first (existing rules), then the look, then a read back. */
export async function writeStoreDesign(db: Db, owner: string, raw: unknown, publish: boolean, announce = false): Promise<{ draftSavedAt: string | null; publishedAt: string | null; published: StoreLook | null; draft: StoreDraft | null }> {
  const imagePrefix = storeImagePrefix(db, owner);
  const parsed = normalizeDraft(raw, imagePrefix);
  if (!parsed) throw new Error('This design could not be read. Reload the editor and try again.');
  const listings = await eligibleListings(db, owner);
  const draft = keepEligible(parsed, listings.map(l => l.id));
  if (!publish) {
    const saved = await db.rpc('store_appearance_save', { _draft: draft });
    if (saved.error) throw new Error(refusal(saved.error));
    const m = (saved.data ?? {}) as Record<string, unknown>;
    return { draftSavedAt: (m['draft_saved_at'] as string | null) ?? null, publishedAt: (m['published_at'] as string | null) ?? null, published: normalizeLook(m['published'], imagePrefix), draft: normalizeDraft(m['draft'], imagePrefix) };
  }
  const social: Record<string, string> = {};
  for (const [platform, value] of Object.entries(draft.identity.social)) {
    const url = storefrontSocialUrl(platform, value);
    if (!url) throw new Error(`Check your ${platform} link.`);
    social[platform] = url;
  }
  // Check first that the look can be saved at all, so store details never change alone.
  const probe = await db.rpc('store_appearance_mine');
  if (probe.error) throw new Error(refusal(probe.error));
  if ((probe.data as Record<string, unknown> | null)?.['allowed'] !== true) throw new Error(refusal({ message: 'STORE_NOT_APPROVED' }));
  const patch = { bio: draft.identity.bio || null, social_links: social, featured_listing_ids: draft.identity.featured, store_logo_url: draft.identity.logo, banner_url: draft.identity.banner };
  const write = await db.from('profiles').update(patch).eq('id', owner);
  if (write.error) throw new Error('Your store details could not be saved. Nothing was published.');
  // The seller's choice to tell followers about this redesign. A first publication is announced once whatever is chosen,
  // and the database allows at most one redesign announcement per 24 hours. A failure here never stops the publication.
  await db.rpc('store_appearance_announce_next', { _on: announce });
  const saved = await db.rpc('store_appearance_save', { _draft: null, _published: draft.look });
  if (saved.error) throw new Error('Your store details were saved, but the design was not published. ' + refusal(saved.error));
  const m = (saved.data ?? {}) as Record<string, unknown>;
  const published = normalizeLook(m['published'], imagePrefix);
  if (JSON.stringify(published) !== JSON.stringify(draft.look)) throw new Error('The published design could not be confirmed. Reload before trying again.');
  return { draftSavedAt: null, publishedAt: (m['published_at'] as string | null) ?? null, published, draft: null };
}
