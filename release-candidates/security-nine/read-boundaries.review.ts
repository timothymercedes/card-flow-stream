/** Review-only adapters. Not imported by the app; require a separately approved cutover. */
export type ReadClient = { from: (table: string) => any; rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

export const PUBLIC_COMPANION_FIELDS = 'id,user_id,name,category,community,arena_category,image_url,wins,losses,title,trophies,arena_rank,longest_win_streak,season_wins';
export async function visibleAchievements(caller: ReadClient) {
  // Existing policy allows only non-secret, caller-unlocked or authorized staff achievements.
  const result = await caller.from('achievements').select('id,slug,title,description,icon,category,xp_reward,is_secret').order('sort_order');
  if (result.error) throw new Error('Achievements are temporarily unavailable.');
  return result.data ?? [];
}

export async function requireVisibleCollector(caller: ReadClient, ownerId: string) {
  const result = await caller.rpc('social_users_unblocked', { _owner: ownerId });
  if (result.error || result.data !== true) throw new Error('Collector unavailable.');
}

export async function visibleArenaProfile(caller: ReadClient, service: ReadClient, ownerId: string) {
  await requireVisibleCollector(caller, ownerId);
  const profile = await caller.from('profiles').select('id,username,avatar_url').eq('id', ownerId).maybeSingle();
  if (profile.error || !profile.data) throw new Error('Collector unavailable.');
  const [companions, badges] = await Promise.all([
    service.from('arena_companions').select(PUBLIC_COMPANION_FIELDS).eq('user_id', ownerId),
    caller.from('arena_badges').select('badge_key').eq('user_id', ownerId),
  ]);
  if (companions.error || badges.error) throw new Error('Collector unavailable.');
  return { profile: profile.data, companions: companions.data ?? [], badges: badges.data ?? [] };
}

type PowerRound = { round: number; mine: number; theirs: number; winner: 'mine' | 'theirs' };
/** Keep outcomes, never reveal power derived from private combat stats. No historical rows are rewritten. */
export function publicBattleRounds(rounds: PowerRound[], flip = false): PowerRound[] {
  return rounds.map(row => {
    const winner = flip ? row.winner === 'mine' ? 'theirs' : 'mine' : row.winner;
    return { round: row.round, mine: winner === 'mine' ? 1 : 0, theirs: winner === 'theirs' ? 1 : 0, winner };
  });
}

/** Fresh accepted-source AND participant checks; old participant rows alone grant nothing. */
export async function currentPrivateParticipant(caller: ReadClient, streamId: string, userId: string, hostId: string) {
  if (!userId) return false;
  if (userId === hostId) return true;
  const [member, invite, request] = await Promise.all([
    caller.from('stream_collab_participants').select('id').eq('stream_id', streamId).eq('user_id', userId).maybeSingle(),
    caller.from('stream_collab_invites').select('id').eq('stream_id', streamId).eq('host_id', hostId).eq('invitee_id', userId).eq('status', 'accepted').limit(1),
    caller.from('stream_collab_join_requests').select('id').eq('stream_id', streamId).eq('host_id', hostId).eq('requester_id', userId).eq('status', 'accepted').limit(1),
  ]);
  if (member.error || invite.error || request.error) throw new Error('Private playback authorization is temporarily unavailable.');
  return !!member.data && ((invite.data?.length ?? 0) > 0 || (request.data?.length ?? 0) > 0);
}