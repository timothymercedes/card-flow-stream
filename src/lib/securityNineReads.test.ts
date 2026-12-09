import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ service: null as any }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder: any = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ get supabaseAdmin() { return fixture.service; } }));
vi.mock('@/lib/collection.functions', () => ({ computeCollectionBooks: vi.fn() }));
import { getRewardsOverview } from './rewards.functions';

function client(rows: Record<string, any>, allowed = true) {
  const calls: Array<{ table: string; columns: string }> = [];
  const from = vi.fn(table => {
    const result = { data: rows[table] ?? [], error: null };
    const q: any = { select: (columns: string) => { calls.push({ table, columns }); return q; }, eq: () => q, in: () => q, limit: () => q, order: () => q, maybeSingle: async () => result, then: (resolve: any) => resolve(result) };
    return q;
  });
  return { from, calls, rpc: vi.fn(async () => ({ data: allowed, error: null })) };
}
beforeEach(() => { fixture.service = client({}); });
describe('selected scan handlers use the real safe read paths', () => {
  it('Rewards returns caller-visible achievements without privileged achievement reads', async () => {
    const caller = client({ achievements: [{ id: 'public', slug: 'public', is_secret: false }] });
    fixture.service = client({ achievements: [{ id: 'secret', slug: 'secret', is_secret: true }], credit_wallets: { balance: 7 } });
    const result = await (getRewardsOverview as any)({ context: { userId: 'me', supabase: caller } });
    expect(result.achievements.map((a: any) => a.slug)).toEqual(['public']);
    expect(fixture.service.from).not.toHaveBeenCalledWith('achievements');
    expect(caller.from).toHaveBeenCalledWith('achievements');
  });
  // The Arena profile, challenge and replay entry points were removed with PullBid Arena's retirement (src/lib/arenaRetired.test.ts).
});