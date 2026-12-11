import { supabase } from '@/integrations/supabase/client';
import type { ProductDetails } from './marketplaceDepartments';
import { AVAILABILITY_COLUMNS, keepBuyable, type AvailabilityListing } from './listingAvailability';
import { withPresentationCovers } from './listingPresentation';
import { readsAsVehicle, type VehicleCandidate } from './vehicleLock';

/** Fresh availability for a page of results; a failed read hides the page rather than showing items that may be gone. */
export async function readAvailability(ids: string[]): Promise<AvailabilityListing[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from('listings').select(AVAILABILITY_COLUMNS).in('id', ids);
  if (error) throw new Error('Marketplace search is unavailable. Please try again.');
  return (data ?? []) as AvailabilityListing[];
}

/** Vehicle sales are open only on a clear "on" from the Owner's switch; any other answer keeps vehicles out of results. */
async function vehiclesOpen(): Promise<boolean> {
  const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('vehicle_marketplace_state');
  return !error && !!data && (data as { enabled?: unknown }).enabled === true;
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
  // Temporary Automotive Vehicle Lock: complete vehicles never appear in search or category results while locked.
  const open = await vehiclesOpen();
  const items = await withPresentationCovers(open ? available : available.filter((i) => !readsAsVehicle(i as VehicleCandidate)));
  // closeMatches: nothing matched as typed and close spellings are shown instead (only once the typo-tolerant search
  // in release-candidates/search-typo-tolerance is applied; until then it is always false).
  return { items: items as any[], total: Math.max(items.length, result.total - (result.items.length - items.length)), closeMatches: result.close_matches === true && items.length > 0 };
}
