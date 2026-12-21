import type { SupabaseClient } from '@supabase/supabase-js';
import { activeFeaturedIds } from './featuredPosts';
import { effectivePhotoVisibility } from './personalPhotoPrivacy';
import { projectFeedProfilePosts, type FeedProfilePost, type RawFeedProfilePost } from './feedProfilePosts';
import { canWatchRating, reelRatingFromPath } from './reelCreator';

/** 18+ comes only from the server-derived verification flag, never from anything the browser says. */
export async function isVerifiedAdult(db: Admin, viewerId: string | null): Promise<boolean> {
  if (!viewerId) return false;
  const r = await db.from('profiles').select('age_verified').eq('id', viewerId).maybeSingle();
  return !r.error && r.data?.age_verified === true;
}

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
  // A featured post is read even after newer posts would have pushed it out of the recent list. It passes the
  // same audience, follow and block rules below as every other post, so featuring never shows it to anyone new.
  const featuredIds = activeFeaturedIds(Date.now());
  const featured = featuredIds.length ? await db.from('personal_social_posts').select(FIELDS).in('audience', audiences).in('id', featuredIds) : { data: [], error: null };
  if (featured.error) throw new Error('Profile posts unavailable.');
  const byId = new Map<string, RawFeedProfilePost>();
  for (const p of [...(shared.data ?? []), ...(own.data ?? []), ...(featured.data ?? [])] as RawFeedProfilePost[]) byId.set(p.id, p);
  return projectProfilePostsFor(db, viewerId, [...byId.values()]);
}

/** Applies the profile page's audience, follow, close-friend and block rules to already-selected posts. */
export async function projectProfilePostsFor(db: Admin, viewerId: string | null, posts: RawFeedProfilePost[]): Promise<FeedProfilePost[]> {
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
  // Allow-listed media fields only; storage paths never leave this function. A video's rating is read from its stored name.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = ((media.data ?? []) as any[]).map(m => ({ id: m.id as string, user_id: m.user_id as string, post_id: (m.post_id ?? null) as string | null, slot: m.slot as string, kind: m.kind as string, photo_visibility: effectivePhotoVisibility(m), rating: m.kind === 'video' ? reelRatingFromPath(m.object_path as string) : null }));
  // R-rated (and unrated) videos: their creator and verified adults only. The whole post is left out for everyone else.
  const gated = rows.filter(m => m.kind === 'video' && m.rating !== 'pg13' && m.user_id !== viewerId);
  const adult = gated.length ? await isVerifiedAdult(db, viewerId) : false;
  const hidden = new Set(gated.filter(m => !canWatchRating(m.rating, { owner: false, adult })).map(m => m.post_id));
  posts = posts.filter(p => !hidden.has(p.id));
  return projectFeedProfilePosts({
    viewerId, posts,
    identities: (identities.data ?? []) as { user_id: string; audience: string }[],
    usernames: (usernames.data ?? []) as { id: string; username: string | null }[],
    media: rows.map(({ user_id: _owner, ...m }) => m),
    blocked: [...column(blockedByMe.data, 'blocked_id'), ...column(blockedMe.data, 'blocker_id')],
    follows: column(follows.data, 'followee_id'),
    closeFriends: column(friends.data, 'owner_id'),
  });
}

export const REEL_PAGE_MEDIA = 60;
/**
 * One page of posts that carry a video, newest first, for Reels. It adds no audience rule of its own:
 * "Only me" posts of other people are never read, and everything else goes through the same projection as the feed.
 */
export async function loadReelPostsFor(db: Admin, viewerId: string | null, before: string | null): Promise<{ posts: FeedProfilePost[]; nextBefore: string | null }> {
  let videos = db.from('personal_social_media').select('post_id,created_at').eq('kind', 'video').eq('slot', 'post').not('post_id', 'is', null).order('created_at', { ascending: false }).limit(REEL_PAGE_MEDIA);
  if (before) videos = videos.lt('created_at', before);
  const media = await videos;
  if (media.error) throw new Error('Reels unavailable.');
  const rows = (media.data ?? []) as { post_id: string; created_at: string }[];
  const ids = [...new Set(rows.map(r => r.post_id))];
  if (!ids.length) return { posts: [], nextBefore: null };
  const found = await db.from('personal_social_posts').select(FIELDS).in('id', ids);
  if (found.error) throw new Error('Reels unavailable.');
  const audiences = viewerId ? ['public', 'followers', 'friends'] : ['public'];
  const allowed = ((found.data ?? []) as RawFeedProfilePost[]).filter(p => p.user_id === viewerId || audiences.includes(p.audience));
  const posts = (await projectProfilePostsFor(db, viewerId, allowed)).filter(p => p.media.some(m => m.kind === 'video'));
  // Page cursor comes only from media of posts this viewer may see, so hidden posts never reveal timestamps.
  const allowedIds = new Set(allowed.map(p => p.id));
  const visibleRows = rows.filter(r => allowedIds.has(r.post_id));
  return { posts, nextBefore: rows.length === REEL_PAGE_MEDIA ? visibleRows[visibleRows.length - 1]?.created_at ?? null : null };
}
