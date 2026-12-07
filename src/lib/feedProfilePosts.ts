import { projectForTier, resolveViewerTier } from './personalProfileAudience';

/** Profile posts shown in the Community Feed. Pure: the server passes relationship
 * facts it read itself, and the same audience rules as the profile page decide. */
export const FEED_PROFILE_POST_LIMIT = 50;
export type FeedProfileMedia = { id: string; kind: string; /** Videos only: the rating chosen at publishing, null when none was recorded. */ rating?: 'pg13' | 'r' | null };
export type FeedProfilePost = { id: string; user_id: string; username: string; caption: string; audience: string; allow_comments: boolean; created_at: string; mine: boolean; media: FeedProfileMedia[] };
export type RawFeedProfilePost = { id: string; user_id: string; caption: string | null; audience: string; allow_comments: boolean | null; created_at: string; collectible_id: string | null };
export type RawFeedProfileMedia = { id: string; post_id: string | null; slot: string; kind: string; photo_visibility: unknown; rating?: 'pg13' | 'r' | null };

export function projectFeedProfilePosts(input: {
  viewerId: string | null;
  posts: RawFeedProfilePost[];
  /** Profile privacy per author. An author without one is shown only to themselves. */
  identities: { user_id: string; audience: string }[];
  usernames: { id: string; username: string | null }[];
  media: RawFeedProfileMedia[];
  /** Authors blocked by, or blocking, the viewer. */
  blocked: string[];
  /** Authors the viewer follows. */
  follows: string[];
  /** Authors who listed the viewer as a close friend. */
  closeFriends: string[];
}): FeedProfilePost[] {
  const names = new Map(input.usernames.map(u => [u.id, u.username]));
  const audiences = new Map(input.identities.map(i => [i.user_id, i.audience]));
  const out: FeedProfilePost[] = [];
  for (const ownerId of new Set(input.posts.map(p => p.user_id))) {
    const username = names.get(ownerId);
    if (!username) continue;
    const tier = resolveViewerTier({ viewerId: input.viewerId, ownerId, blockedEitherWay: input.blocked.includes(ownerId), follows: input.follows.includes(ownerId), closeFriend: input.closeFriends.includes(ownerId) });
    const identityAudience = audiences.get(ownerId) ?? 'only_me';
    const posts = input.posts.filter(p => p.user_id === ownerId);
    const ids = new Set(posts.map(p => p.id));
    const seen = projectForTier(tier, identityAudience, { posts, media: input.media.filter(m => !!m.post_id && ids.has(m.post_id)), comments: [], reactions: [] });
    for (const p of seen.posts) out.push({
      id: p.id, user_id: ownerId, username, caption: p.caption ?? '', audience: p.audience, allow_comments: p.allow_comments !== false, created_at: p.created_at, mine: tier === 'owner',
      media: seen.media.filter(m => m.post_id === p.id).map(m => (m.kind === 'video' ? { id: m.id, kind: m.kind, rating: m.rating ?? null } : { id: m.id, kind: m.kind })),
    });
  }
  return out.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, FEED_PROFILE_POST_LIMIT);
}
