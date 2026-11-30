import { isSoldListing } from './socialInteractions';

/** Saved history never makes a hidden, cancelled or other-division listing public. */
export function savedListingVisible(l: { visibility: string | null; channel: string | null; is_demo: boolean | null; auction_status: string | null; expires_at: string | null; closed_at: string | null; closed_by: string | null; quantity: number | null; sold_count: number | null }, now = Date.now()) {
  return l.visibility === 'public' && (!l.channel || l.channel === 'marketplace') && !l.is_demo && !['draft', 'private', 'cancelled'].includes(l.auction_status ?? '') && (isSoldListing(l) || !!l.expires_at && Date.parse(l.expires_at) > now);
}