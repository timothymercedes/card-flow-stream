import { describe, expect, it, vi } from 'vitest';
import { ARENA_PUBLIC_COLUMNS, filterArenaAuthors, publicArenaRounds, requireArenaAudience } from './arenaPrivacy';

describe('Arena privacy in all public standings and battle results', () => {
  it('public columns omit every private combat field', () => {
    for (const field of ['attack', 'defense', 'speed', 'hidden_traits', 'xp', 'level', 'vault_card_id', 'cosmetics']) expect(ARENA_PUBLIC_COLUMNS.split(',')).not.toContain(field);
    expect(ARENA_PUBLIC_COLUMNS.split(',')).toContain('arena_rank');
  });
  it('private power cannot appear in a new result or a historical replay projection', () => {
    const stored = [{ round: 1, mine: 481, theirs: 956, winner: 'theirs' as const }];
    expect(publicArenaRounds(stored)).toEqual([{ round: 1, mine: 0, theirs: 1, winner: 'theirs' }]);
    expect(stored[0]?.theirs).toBe(956);
  });
  it('requires the authoritative two-way visibility result', async () => {
    const rpc = vi.fn(async () => ({ data: false, error: null }));
    await expect(requireArenaAudience({ rpc }, 'other')).rejects.toThrow('unavailable');
    expect(rpc).toHaveBeenCalledWith('social_users_unblocked', { _owner: 'other' });
  });
  it('visibility errors fail closed', async () => {
    await expect(requireArenaAudience({ rpc: async () => ({ data: true, error: 'unavailable' }) }, 'other')).rejects.toThrow('unavailable');
  });
  it('blocks both directions without hiding self or unrelated collectors', async () => {
    const q: any = { select: () => q, or: vi.fn(async () => ({ data: [{ blocker_id: 'me', blocked_id: 'a' }, { blocker_id: 'b', blocked_id: 'me' }], error: null })) };
    const service = { from: vi.fn(() => q) };
    expect(await filterArenaAuthors(service, [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }, { user_id: 'me' }], 'me')).toEqual([{ user_id: 'c' }, { user_id: 'me' }]);
    expect(service.from).toHaveBeenCalledWith('user_blocks');
  });
  it('a block lookup failure cannot return rows as public', async () => {
    const q: any = { select: () => q, or: async () => ({ data: null, error: 'unavailable' }) };
    await expect(filterArenaAuthors({ from: () => q }, [{ user_id: 'other' }], 'me')).rejects.toThrow('unavailable');
  });
  it('preserves genuine guest public standings without pretending to have a signed-in viewer', async () => {
    const service = { from: vi.fn() }; const rows = [{ user_id: 'public' }];
    expect(await filterArenaAuthors(service, rows)).toBe(rows); expect(service.from).not.toHaveBeenCalled();
  });
});