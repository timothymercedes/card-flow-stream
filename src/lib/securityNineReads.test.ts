import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ service: null as any }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder: any = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ get supabaseAdmin() { return fixture.service; } }));
vi.mock('@/lib/collection.functions', () => ({ computeCollectionBooks: vi.fn() }));
import { getRewardsOverview } from './rewards.functions';
import { getArenaProfile, challengeUser, challengeAndResolve, getBattleReplay } from './arena.functions';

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
  it('blocked Arena profile fails before privileged reads', async () => {
    const caller = client({}, false);
    await expect((getArenaProfile as any)({ data: { userId: 'blocked' }, context: { userId: 'me', supabase: caller } })).rejects.toThrow('unavailable');
    expect(fixture.service.from).not.toHaveBeenCalled();
  });
  it('Arena badges use caller rules and the companion query omits secrets', async () => {
    const caller = client({ arena_badges: [{ badge_key: 'first_win' }] });
    fixture.service = client({ profiles: { id: 'other', username: 'other', avatar_url: null }, arena_companions: [] });
    const result = await (getArenaProfile as any)({ data: { userId: 'other' }, context: { userId: 'me', supabase: caller } });
    expect(result.badges).toEqual(['first_win']);
    expect(fixture.service.from).not.toHaveBeenCalledWith('arena_badges');
    const columns = fixture.service.calls.find((row: any) => row.table === 'arena_companions')?.columns.split(',');
    expect(columns).not.toContain('attack'); expect(columns).not.toContain('xp');
  });
  it('direct collector challenges check blocking before computing or changing a battle', async () => {
    await expect((challengeUser as any)({ data: { myCompanionId: 'mine', targetUserId: 'blocked' }, context: { userId: 'me', supabase: client({}, false) } })).rejects.toThrow('unavailable');
    expect(fixture.service.from).not.toHaveBeenCalled();
  });
  it('companion challenges refuse blocked opponents before resolving combat', async () => {
    fixture.service = client({ arena_companions: { id: 'mine', user_id: 'me' } });
    await expect((challengeAndResolve as any)({ data: { myCompanionId: 'mine', opponentCompanionId: 'other' }, context: { userId: 'me', supabase: client({}, false) } })).rejects.toThrow('unavailable');
    expect(fixture.service.from).not.toHaveBeenCalledWith('arena_battles');
  });
  it('old replay responses hide private power without rewriting the original battle', async () => {
    const log = [{ round: 1, mine: 620, theirs: 888, winner: 'theirs' }];
    fixture.service = client({ arena_battles: { id: 'battle', challenger_id: 'me', opponent_id: 'other', challenger_companion_id: 'mine', opponent_companion_id: 'opp', winner_companion_id: 'opp', battle_type: 'pvp', log }, arena_companions: [] });
    const result = await (getBattleReplay as any)({ data: { battleId: 'battle' }, context: { userId: 'me', supabase: client({}) } });
    expect(result.result.log).toEqual([{ round: 1, mine: 0, theirs: 1, winner: 'theirs' }]);
    expect(log[0]?.theirs).toBe(888);
  });
});