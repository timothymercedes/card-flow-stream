import { supabase } from '@/integrations/supabase/client';
import type { ProductDetails } from './marketplaceDepartments';
import { AVAILABILITY_COLUMNS, keepBuyable, type AvailabilityListing } from './listingAvailability';
import { withPresentationCovers } from './listingPresentation';

/** Fresh availability for a page of results; a failed read hides the page rather than showing items that may be gone. */
export async function readAvailability(ids: string[]): Promise<AvailabilityListing[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from('listings').select(AVAILABILITY_COLUMNS).in('id', ids);
  if (error) throw new Error('Marketplace search is unavailable. Please try again.');
  return (data ?? []) as AvailabilityListing[];
}

export async function searchMarketplace(q = '', department = 'all', filters: ProductDetails = {}, page = 1, limit = 40) {
  const { data, error } = await supabase.rpc('search_marketplace', {
    _query: q.slice(0,200), _department: department, _filters: filters, _page: page, _limit: limit,
  });
  if (error) throw new Error('Marketplace search is unavailable. Please try again.');
  const result = data as unknown as { items: Record<string, any>[]; total: number; close_matches?: boolean };
  // The search itself does not yet leave out closed or sold-out listings (database correction prepared in
  // release-candidates/listing-availability); until it is applied every result is rechecked here.
  const available: Array<Record<string, any> & { id: string }> = keepBuyable(result.items as Array<Record<string, any> & { id: string }>, await readAvailability(result.items.map((i) => String(i['id']))));
  const items = await withPresentationCovers(available);
  // closeMatches: nothing matched as typed and close spellings are shown instead (only once the typo-tolerant search
  // in release-candidates/search-typo-tolerance is applied; until then it is always false).
  return { items: items as any[], total: Math.max(items.length, result.total - (result.items.length - items.length)), closeMatches: result.close_matches === true && items.length > 0 };
}
