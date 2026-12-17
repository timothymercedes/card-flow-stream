import { describe, it, expect } from 'vitest';
import { savedListingVisible } from './listingFavorites';
const sold = { visibility: 'public', channel: 'marketplace', is_demo: false, auction_status: 'sold', expires_at: '2026-01-01', closed_at: null, closed_by: null, quantity: 1, sold_count: 1 };
const now = Date.parse('2026-11-30');
describe('saved Marketplace history', () => {
  it('retains a sold item after its old listing expiry', () => expect(savedListingVisible(sold, now)).toBe(true));
  it('never reveals a listing made private after it was saved', () => expect(savedListingVisible({ ...sold, visibility: 'only_me' }, now)).toBe(false));
  it('keeps PB Store and Bazaar out of Marketplace favorites', () => { expect(savedListingVisible({ ...sold, channel: 'pb_store' }, now)).toBe(false); expect(savedListingVisible({ ...sold, channel: 'pb_bazaar' }, now)).toBe(false); });
  it('does not call an ended unsold auction sold', () => expect(savedListingVisible({ ...sold, sold_count: 0, auction_status: 'expired' }, now)).toBe(false));
  it('does not retain cancelled or demo listings as public history', () => { expect(savedListingVisible({ ...sold, auction_status: 'cancelled' }, now)).toBe(false); expect(savedListingVisible({ ...sold, is_demo: true }, now)).toBe(false); });
});