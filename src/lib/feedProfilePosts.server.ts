import type { SupabaseClient } from '@supabase/supabase-js';
import { effectivePhotoVisibility } from './personalPhotoPrivacy';
import { projectFeedProfilePosts, type FeedProfilePost, type RawFeedProfilePost } from './feedProfilePosts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;
const FIELDS = 'id,user_id,caption,audience,allow_comments,collectible_id,created_at';

/** Recent profile posts for the Community Feed. The caller must have passed the
 * personal-profile release gate; any failed read fails closed (throws). */
export async function loadFeedProfilePostsFor(db: Admin, viewerId: string | null): Promise<FeedProfilePost[]> {
  // "Only me" posts of other people are never read at all.
  const audiences = viewerId ? ['public', 'followers', 'friends'] : ['public'];
  const [shared, own] = await Promise.all([
    db.from('personal_social_posts').select(FIELDS).in('audience', audiences).order('created_at', { ascending: false }).limit(80),
    viewerId ? db.from('personal_social_posts').select(FIELDS).eq('user_id', viewerId).order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [], error: null }),
  ]);
  if (shared.error || own.error) throw new Error('Profile posts unavailable.');
  const byId = new Map<string, RawFeedProfilePost>();
  for (const p of [...(shared.data ?? []), ...(own.data ?? [])] as RawFeedProfilePost[]) byId.set(p.id, p);
  const posts = [...byId.values()];
  if (!posts.length) return [];
  const authors = [...new Set(posts.map(p => p.user_id))];
  const others = authors.filter(a => a !== viewerId);
  const none = Promise.resolve({ data: [] as Record<string, string>[], error: null });
  const signedIn = !!viewerId && others.length > 0;
  const [identities, usernames, media, blockedByMe, blockedMe, follows, friends] = await Promise.all([
    db.from('personal_social_identities').select('user_id,audience').in('user_id', authors),
    db.from('profiles').select('id,username').in('id', authors),
    db.from('personal_social_media').select('*').in('post_id', posts.map(p => p.id)).eq('slot', 'post').limit(500),
    signedIn ? db.from('user_blocks').select('blocked_id').eq('blocker_id', viewerId).in('blocked_id', others) : none,
    signedIn ? db.from('user_blocks').select('blocker_id').eq('blocked_id', viewerId).in('blocker_id', others) : none,
    signedIn ? db.from('follows').select('followee_id').eq('follower_id', viewerId).in('followee_id', others) : none,
    signedIn ? db.from('story_close_friends').select('owner_id').eq('friend_id', viewerId).in('owner_id', others) : none,
  ]);
  if (identities.error || usernames.error || media.error || blockedByMe.error || blockedMe.error || follows.error || friends.error) throw new Error('Profile posts unavailable.');
  const column = (rows: unknown, key: string) => ((rows ?? []) as Record<string, string>[]).map(r => r[key]).filter((v): v is string => !!v);
  return projectFeedProfilePosts({
    viewerId, posts,
    identities: (identities.data ?? []) as { user_id: string; audience: string }[],
    usernames: (usernames.data ?? []) as { id: string; username: string | null }[],
    // Allow-listed media fields only; storage paths never leave this function.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    media: ((media.data ?? []) as any[]).map(m => ({ id: m.id as string, post_id: (m.post_id ?? null) as string | null, slot: m.slot as string, kind: m.kind as string, photo_visibility: effectivePhotoVisibility(m) })),
    blocked: [...column(blockedByMe.data, 'blocked_id'), ...column(blockedMe.data, 'blocker_id')],
    follows: column(follows.data, 'followee_id'),
    closeFriends: column(friends.data, 'owner_id'),
  });
}
