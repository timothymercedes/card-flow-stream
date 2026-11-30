import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { isSoldListing } from './socialInteractions';
import { savedListingVisible } from './listingFavorites';

const listingId = z.object({ id: z.string().uuid() });
// No winning buyer, supplier details, private addresses or financial ledger fields.
const savedProjection = 'id,seller_id,title,description,image_url,back_image_url,product_details,price,buy_now_price,current_bid,starting_bid,is_auction,listing_type,category,department,condition,created_at,closed_at,closed_by,auction_status,auction_ends_at,expires_at,quantity,sold_count,visibility,channel,is_demo,accepts_offers,accepts_trades,shipping_price';
export const getFavoriteIds = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await context.supabase.from('listing_favorites').select('listing_id').eq('user_id', context.userId).limit(5000);
  if (r.error) throw new Error('Saved items could not load.');
  return (r.data ?? []).map(f => f.listing_id);
});
export const setListingFavorite = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listingId.extend({ saved: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    if (data.saved) {
      const l = await context.supabase.from('listings').select('visibility,channel,is_demo,auction_status,expires_at,closed_at,closed_by,quantity,sold_count').eq('id', data.id).maybeSingle();
      if (l.error || !l.data || !savedListingVisible(l.data)) throw new Error('This Marketplace item is unavailable.');
    }
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const r = data.saved ? await db.from('listing_favorites').upsert({ user_id: context.userId, listing_id: data.id }, { onConflict: 'user_id,listing_id', ignoreDuplicates: true }) : await db.from('listing_favorites').delete().eq('user_id', context.userId).eq('listing_id', data.id);
    if (r.error) throw new Error('Favorite could not be saved.');
    const check = await context.supabase.from('listing_favorites').select('listing_id').eq('user_id', context.userId).eq('listing_id', data.id).maybeSingle();
    if (check.error || !!check.data !== data.saved) throw new Error('Saved item could not be confirmed.');
    return { saved: !!check.data };
  });
export const listSavedListings = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ page: z.number().int().min(1).max(1000).default(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from('listing_favorites').select('listing_id,created_at', { count: 'exact' }).eq('user_id', context.userId).order('created_at', { ascending: false }).order('listing_id').range((data.page - 1) * 24, data.page * 24 - 1);
    if (r.error) throw new Error('Saved items could not load.');
    const ids = (r.data ?? []).map(f => f.listing_id);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const ls = ids.length ? await db.from('listings').select(savedProjection).in('id', ids) : { data: [], error: null };
    if (ls.error) throw new Error('Saved listings could not load.');
    const map = new Map((ls.data ?? []).filter(l => savedListingVisible(l)).map(l => [l.id, l]));
    return { total: r.count ?? 0, items: ids.map(id => { const l = map.get(id); return { id, listing: l ?? null, sold: l ? isSoldListing(l) : false }; }) };
  });
export const getSavedSoldDetail = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listingId.parse(input))
  .handler(async ({ data, context }) => {
    const own = await context.supabase.from('listing_favorites').select('listing_id').eq('user_id', context.userId).eq('listing_id', data.id).maybeSingle();
    if (own.error || !own.data) return null;
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const l = await db.from('listings').select(savedProjection).eq('id', data.id).maybeSingle();
    if (l.error) throw new Error('Saved listing could not load.');
    if (!l.data || !savedListingVisible(l.data) || !isSoldListing(l.data)) return null;
    return { ...l.data, closed_at: l.data.closed_at ?? l.data.created_at, saved_sold_detail: true };
  });