type ArenaReader = { from: (table: string) => any };

/** Public Arena responses contain standings only; never combat secrets or derived power. */
export const ARENA_PUBLIC_COLUMNS = 'id,user_id,name,category,community,arena_category,image_url,wins,losses,title,trophies,arena_rank,longest_win_streak,season_wins';
export function publicArenaRounds(rounds: Array<{ round: number; mine: number; theirs: number; winner: 'mine' | 'theirs' }>) {
  return rounds.map(row => ({ round: row.round, mine: row.winner === 'mine' ? 1 : 0, theirs: row.winner === 'theirs' ? 1 : 0, winner: row.winner }));
}

export async function requireArenaAudience(caller: { rpc: (name: 'social_users_unblocked', args: { _owner: string }) => PromiseLike<{ data: unknown; error: unknown }> }, ownerId: string) {
  const { data, error } = await caller.rpc('social_users_unblocked', { _owner: ownerId });
  if (error || data !== true) throw new Error('Collector unavailable.');
}

/** Filters both block directions; public handlers resolve optional bearer identity server-side first. */
export async function filterArenaAuthors<T extends { user_id: string }>(service: ArenaReader, rows: T[], verifiedViewerId?: string): Promise<T[]> {
  if (!rows.length) return rows;
  const viewerId = verifiedViewerId;
  if (!viewerId) return rows;
  const owners = [...new Set(rows.map(row => row.user_id))].filter(owner => owner !== viewerId);
  if (!owners.length) return rows;
  const { data, error } = await service.from('user_blocks').select('blocker_id,blocked_id')
    .or(`and(blocker_id.eq.${viewerId},blocked_id.in.(${owners.join(',')})),and(blocked_id.eq.${viewerId},blocker_id.in.(${owners.join(',')}))`);
  if (error) throw new Error('Collector access is temporarily unavailable.');
  const hidden = new Set((data ?? []).map((row: { blocker_id: string; blocked_id: string }) => row.blocker_id === viewerId ? row.blocked_id : row.blocker_id));
  return rows.filter(row => !hidden.has(row.user_id));
}