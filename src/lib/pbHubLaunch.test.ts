import { describe, it, expect, vi } from 'vitest';
import { pbHubCanActivate, phase1ShoppingItem } from './pbHubLaunch';
import { assertPbHubOrdersOpen } from './pbHubLaunch.server';
function db(channel: string, enabled: boolean, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data: enabled, error }));
  return { rpc, from: () => ({ select: () => ({ in: async () => ({ data: [{ channel }], error: null }) }) }) };
}
describe('PB Store Phase 2 restrictions', () => {
  it('cannot activate without both approved Phase 2 configuration and stock', () => {
    expect(pbHubCanActivate({ phase2Ready: false, stocked: true })).toBe(false);
    expect(pbHubCanActivate({ phase2Ready: true, stocked: false })).toBe(false);
    expect(pbHubCanActivate({ phase2Ready: true, stocked: true })).toBe(true);
  });
  it('removes only Hub shopping items from Phase 1 feeds', () => {
    expect(phase1ShoppingItem('pb_store')).toBe(false);
    for (const channel of ['marketplace', 'bazaar', 'live', null]) expect(phase1ShoppingItem(channel)).toBe(true);
  });
  it('refuses retained Hub orders before payment provider access', async () => {
    await expect(assertPbHubOrdersOpen(db('pb_store', false), [{ listing_id: 'hub' }])).rejects.toThrow('coming soon');
    await expect(assertPbHubOrdersOpen(db('marketplace', false), [{ company_retail: true }])).rejects.toThrow('coming soon');
  });
  it('fails closed when public status cannot be verified', async () => {
    await expect(assertPbHubOrdersOpen(db('pb_store', true, new Error('offline')), [{ listing_id: 'hub' }])).rejects.toThrow('coming soon');
  });
  it('leaves non-Hub checkout unchanged', async () => {
    const c = db('marketplace', false);
    await expect(assertPbHubOrdersOpen(c, [{ listing_id: 'market' }])).resolves.toBeUndefined();
    expect(c.rpc).not.toHaveBeenCalled();
  });
  it('allows Hub checkout only after authoritative activation', async () => {
    await expect(assertPbHubOrdersOpen(db('pb_store', true), [{ listing_id: 'hub' }])).resolves.toBeUndefined();
  });
});
