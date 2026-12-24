import { publicActivityRows } from './publicActivityPosts.server';
import { normalizePersonalLinks } from './personalSocialLinks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { testerHiddenFrom } from './testerScope.server';
import { currentPicturePost, publicPictureAlbum } from './memberPhotoAlbum.server';
import type { AlbumPicture } from './memberPhotoAlbum';
import { resolveViewerTier, allowedAudiences, projectForTier, canSeeIdentity, pageBounds, PUBLIC_MEDIA_SLOTS, canSee, canSeePhoto, canSeeProfilePhoto, type ViewerTier, mediaIdentityAudience } from './personalProfileAudience';

import { visitorGateDecision, RELEASE_ENV } from './personalProfileRelease';
import { effectivePhotoVisibility } from './personalPhotoPrivacy';
import { loadCommunityPostsFor, type CommunityProfilePost } from './communityProfilePosts.server';
import { canWatchRating, reelRatingFromPath } from './reelCreator';
import { isVerifiedAdult } from './feedProfilePosts.server';
import { normalizePageWallpaper, wallpaperUploadPrefix } from './pageWallpaper';
import { normalizePersonalLook, type PersonalLook } from './personalAppearance';
/** Server-only gate: default OFF; when ON every request still passes the full audience checks. */
export function assertIsolatedPersonalProfile(request: Request) {
  const d = visitorGateDecision({ releaseFlag: process.env[RELEASE_ENV], backendUrl: process.env['SUPABASE_URL'], requestUrl: request.url });
  if (!d.allowed) throw new Error(d.reason);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;
export async function admin(): Promise<Admin> { return (await import('@/integrations/supabase/client.server')).supabaseAdmin as unknown as Admin; }

/** Verifies the bearer token with the auth server; absent/invalid → guest. */
export async function optionalViewer(db: Admin, request: Request): Promise<string | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || token.startsWith('sb_')) return null;
  const { data, error } = await db.auth.getUser(token);
  return error ? null : data.user?.id ?? null;
}
export async function relationship(db: Admin, viewerId: string | null, ownerId: string): Promise<ViewerTier> {
  if (viewerId === ownerId) return 'owner';
  if (!viewerId) return resolveViewerTier({ viewerId, ownerId, blockedEitherWay: false, follows: false, closeFriend: false });
  const [blocks, follow, friend] = await Promise.all([
    db.from('user_blocks').select('blocker_id').or(`and(blocker_id.eq.${ownerId},blocked_id.eq.${viewerId}),and(blocker_id.eq.${viewerId},blocked_id.eq.${ownerId})`).limit(1),
    db.from('follows').select('follower_id').eq('follower_id', viewerId).eq('followee_id', ownerId).limit(1),
    db.from('story_close_friends').select('friend_id').eq('owner_id', ownerId).eq('friend_id', viewerId).limit(1),
  ]);
  // Any failed relationship read fails closed.
  if (blocks.error || follow.error || friend.error) return 'blocked';
  return resolveViewerTier({ viewerId, ownerId, blockedEitherWay: (blocks.data ?? []).length > 0, follows: (follow.data ?? []).length > 0, closeFriend: (friend.data ?? []).length > 0 });
}
async function findOwner(db: Admin, username: string) {
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!/^[a-z0-9_.-]{1,40}$/i.test(username) || uuid.test(username)) return null;
  // Both names are looked up together; the social identity still wins when it matches.
  const [direct, profile] = await Promise.all([
    db.from('personal_social_identities').select('user_id,username,display_name,bio,audience,activity_audience,social_links').eq('username', username.toLowerCase()).maybeSingle(),
    // Platform usernames (feeds, comments, search) map to the same person's social identity.
    db.from('profiles').select('id,username,bio').ilike('username', username).maybeSingle(),
  ]);
  if (direct.data) return direct.data;
  if (!profile.data) return null;
  const linked = (await db.from('personal_social_identities').select('user_id,username,display_name,bio,audience,activity_audience,social_links').eq('user_id', profile.data.id).maybeSingle()).data;
  if (linked) return linked;
  // Not customized yet: show the same public basics the storefront already shows.
  return { user_id: profile.data.id, username: profile.data.username, display_name: profile.data.username, bio: profile.data.bio ?? null, audience: 'public', activity_audience: 'public' };
}
const text = (v: unknown) => typeof v === 'string' ? v : null;
type VisitorPost = { id: string; caption: string; audience: string; source: 'feed' | 'personal'; image_url: string | null; allow_comments: boolean; pinned: boolean; collectible_id: string | null; created_at: string; activity_kind: string | null; activity_source_id: string | null; activity_href: string | null };
export const UNAVAILABLE = { unavailable: true as const, restricted: false, staff_gate: false, locked: false, activity_visible: false, tier: null, extras: null, identity: null, wallpaper: null, look: null as PersonalLook | null, posts: [] as VisitorPost[], media: [], comments: [], reactions: [], cards: [], communityPosts: [] as CommunityProfilePost[], pictureAlbum: [] as AlbumPicture[], avatarPostId: null as string | null, nextCursor: null as number | null };

/** Public-safe header extras: photo, store presence, follow counts, join date. */
async function profileExtras(db: Admin, userId: string) {
  const [p, listings, fers, fing, ident] = await Promise.all([
    db.from('profiles').select('avatar_url,is_seller,shop_name,created_at,profile_cover_position,profile_layout').eq('id', userId).maybeSingle(),
    db.from('listings').select('id', { count: 'exact', head: true }).eq('seller_id', userId).eq('visibility', 'public').eq('auction_status', 'active'),
    db.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', userId),
    db.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', userId),
    db.from('personal_social_identities').select('user_id').eq('user_id', userId).maybeSingle(),
  ]);
  const d: any = p.data ?? {};
  return { profile_id: userId, avatar_url: (d.avatar_url as string | null) ?? null, has_personal: !!ident.data, has_store: d.is_seller === true || (listings.count ?? 0) > 0, shop_name: (d.shop_name as string | null) ?? null, followers: fers.count ?? 0, following: fing.count ?? 0, joined: (d.created_at as string | null) ?? null, cover_position: (d.profile_cover_position as number | null) ?? 50, layout: ((d.profile_layout as string | null) ?? 'classic') as 'classic' | 'centered' | 'compact' };
}

export type AuthorPicture = { avatar_url: string | null; mediaId: string | null };
const NO_PICTURE: AuthorPicture = { avatar_url: null, mediaId: null };
/**
 * Only what a post's small author picture needs: the same answer the full profile read gives for the picture
 * (hidden testers and blocked relationships get nothing; otherwise the profile photo is visible to everyone), without
 * reading the member's posts, comments, albums and counts. The picture's bytes are still authorized per request.
 */
export async function loadAuthorPicture(db: Admin, viewerId: string | null, username: string): Promise<AuthorPicture> {
  const identity = await findOwner(db, username);
  if (!identity) return NO_PICTURE;
  const [hidden, tier, profile, avatar] = await Promise.all([
    testerHiddenFrom(db, viewerId, identity.user_id),
    relationship(db, viewerId, identity.user_id),
    db.from('profiles').select('avatar_url').eq('id', identity.user_id).maybeSingle(),
    db.from('personal_social_media').select('id').eq('user_id', identity.user_id).eq('slot', 'avatar').order('created_at', { ascending: false }).limit(1),
  ]);
  if (hidden || !canSeeProfilePhoto(tier)) return NO_PICTURE;
  return { avatar_url: ((profile.data as { avatar_url?: string | null } | null)?.avatar_url) ?? null, mediaId: ((avatar.data ?? [])[0] as { id?: string } | undefined)?.id ?? null };
}

/**
 * The Staff Portal names its access in this header on media requests. Returns a check that the access belongs to the
 * caller, is for a private profile of that member and is still open; undefined when the request carries no access.
 */
export const STAFF_ACCESS_HEADER = 'x-staff-access';
export function staffAccessFromRequest(request: Request): ((ownerId: string) => Promise<boolean>) | undefined {
  const session = request.headers.get(STAFF_ACCESS_HEADER) ?? '';
  const authorization = request.headers.get('authorization') ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session) || !authorization) return undefined;
  return async (ownerId) => {
    const [{ requestReadClient }, { checkStaffAccess }] = await Promise.all([import('./securityAccount.server'), import('./staffAccess.server')]);
    // Asked as the staff member, without extending the access: the database confirms it is theirs and still open.
    const state = await checkStaffAccess(requestReadClient(authorization) as never, session, false);
    return state.active && state.category === 'private_profile' && state.targetUserId === ownerId;
  };
}

/** Staff tier of a user from user_roles, or null. */
export async function staffRoleOf(db: Admin, userId: string): Promise<string | null> {
  const r = await db.from('user_roles').select('role').eq('user_id', userId);
  const roles = ((r.data ?? []) as { role: string }[]).map(x => x.role);
  return ['owner', 'admin', 'moderator', 'support'].find(x => roles.includes(x)) ?? null;
}
export async function resolveProfileOwner(db: Admin, username: string) { return findOwner(db, username); }

/** staffAccess: set only after a staff reason was logged; gives close-friend level access (never 'only me'). */
export async function loadVisitorProfile(db: Admin, viewer: string | null | Promise<string | null>, username: string, cursor?: number, staffAccess = false) {
  // Who is looking and whose profile it is do not depend on each other, so both are asked at once.
  const [identity, viewerId] = await Promise.all([findOwner(db, username), viewer]);
  if (!identity) return UNAVAILABLE;
  // Private testing program: a tester's profile exists only for testers and staff.
  // Asked together: each answer is one trip to the database, and a profile used to make them one after another.
  const [hidden, related] = await Promise.all([testerHiddenFrom(db, viewerId, identity.user_id), relationship(db, viewerId, identity.user_id)]);
  if (hidden) return UNAVAILABLE;
  let tier = related;
  if (staffAccess && tier !== 'owner') tier = 'friend';
  if (tier === 'blocked') return UNAVAILABLE;
  const activity_visible = canSee(tier, (identity as { activity_audience?: string }).activity_audience ?? 'public');
  if (!canSeeIdentity(tier, identity.audience)) {
    // Regular browsing: a staff member is an ordinary member here. No staff form, no extra access; a private profile
    // is opened by staff only from the Staff Portal (staffOpenPrivateProfile), never from this read.
    const staff_gate = false;
    // Private social profile: show only the basics already public on the storefront
    // plus approved public feed posts. No private social posts, media or comments.
    const [base, legacy, extras, avatar, communityPosts] = await Promise.all([
      db.from('profiles').select('username,bio').eq('id', identity.user_id).maybeSingle(),
      cursor ? Promise.resolve({ data: [] as any[] }) : db.from('posts').select('id,caption,image_url,allow_comments,created_at,activity_kind,activity_source_id,activity_href').eq('user_id', identity.user_id).is('deleted_at', null).eq('visibility', 'public').eq('moderation_status', 'approved').order('created_at', { ascending: false }).limit(50),
      profileExtras(db, identity.user_id),
      db.from('personal_social_media').select('id,post_id,kind,slot,created_at').eq('user_id', identity.user_id).eq('slot', 'avatar').order('created_at', { ascending: false }).limit(1),
      cursor ? Promise.resolve([]) : loadCommunityPostsFor(db, identity.user_id),
    ]);
    const uname = base.data?.username ?? identity.username;
    return { unavailable: false as const, restricted: true, staff_gate, locked: false, activity_visible, tier, extras, wallpaper: null, look: null as PersonalLook | null, identity: { username: uname, display_name: uname, bio: base.data?.bio ?? null, social_links: normalizePersonalLinks([]) },
      posts: (await publicActivityRows<any>(legacy.data ?? [])).map((l: any): VisitorPost => ({ id: l.id, caption: l.caption ?? '', audience: 'public', source: 'feed', image_url: l.image_url ?? null, allow_comments: l.allow_comments !== false, pinned: false, collectible_id: null, created_at: l.created_at, activity_kind: l.activity_kind ?? null, activity_source_id: l.activity_source_id ?? null, activity_href: l.activity_href ?? null })),
      media: (avatar.data ?? []).map((m: any) => ({ id: m.id as string, post_id: null as string | null, kind: m.kind as string, slot: m.slot as string, created_at: (m.created_at ?? null) as string | null })), comments: [], reactions: [], cards: [], communityPosts, pictureAlbum: [] as AlbumPicture[], avatarPostId: null as string | null, nextCursor: null as number | null };
  }
  const audiences = allowedAudiences(tier);
  const { from, to } = pageBounds(cursor);
  // The query itself filters by audience; projectForTier re-checks every row.
  // Everything that depends only on who is looking is asked for at once; the answers used to be fetched one after
  // another, which made a profile several times slower than it needs to be.
  const settled = <T,>(work: Promise<T>) => work.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
  const extrasPromise = settled(profileExtras(db, identity.user_id));
  const wallpaperPromise = db.from('personal_wallpapers').select('design').eq('user_id', identity.user_id).maybeSingle();
  // Only the published look is ever read for a visitor; the owner's draft never leaves the owner's own studio.
  const lookPromise = db.from('personal_appearance').select('look').eq('user_id', identity.user_id).maybeSingle();
  const showPictures = !cursor && canSeeProfilePhoto(tier);
  const communityPromise = settled(cursor ? Promise.resolve([]) : loadCommunityPostsFor(db, identity.user_id));
  const albumPromise = settled(showPictures ? publicPictureAlbum(db, identity.user_id) : Promise.resolve([] as AlbumPicture[]));
  const avatarPostPromise = settled(showPictures ? currentPicturePost(db, identity.user_id) : Promise.resolve(null));
  const [postsRes, legacy] = await Promise.all([
    db.from('personal_social_posts').select('id,caption,audience,allow_comments,pinned,collectible_id,created_at').eq('user_id', identity.user_id).in('audience', audiences).order('created_at', { ascending: false }).range(from, to),
    // Older public feed posts appear on the first page (read-only, already public in the feed).
    cursor ? Promise.resolve({ data: [] as any[] }) : db.from('posts').select('id,caption,image_url,allow_comments,created_at,activity_kind,activity_source_id,activity_href').eq('user_id', identity.user_id).is('deleted_at', null).eq('visibility', 'public').eq('moderation_status', 'approved').order('created_at', { ascending: false }).limit(50),
  ]);
  if (postsRes.error) throw new Error('Profile unavailable.');
  const posts: any[] = postsRes.data ?? [];
  if (!cursor) {
    for (const l of await publicActivityRows<any>(legacy.data ?? [])) posts.push({ id: l.id, caption: l.caption ?? '', audience: 'public', source: 'feed' as const, image_url: l.image_url ?? null, allow_comments: l.allow_comments, pinned: false, collectible_id: null, created_at: l.created_at, activity_kind: l.activity_kind ?? null, activity_source_id: l.activity_source_id ?? null, activity_href: l.activity_href ?? null });
    posts.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  }
  const ids = posts.map(p => p.id);
  const [mediaRes, commentsRes, reactionsRes] = await Promise.all([
    db.from('personal_social_media').select('*').eq('user_id', identity.user_id).or(ids.length ? `post_id.in.(${ids.join(',')}),slot.in.(${PUBLIC_MEDIA_SLOTS.join(',')})` : `slot.in.(${PUBLIC_MEDIA_SLOTS.join(',')})`).limit(500),
    ids.length ? db.from('personal_social_comments').select('id,post_id,content,created_at').in('post_id', ids).order('created_at').limit(500) : Promise.resolve({ data: [], error: null }),
    ids.length ? db.from('personal_social_reactions').select('post_id,user_id').in('post_id', ids).limit(2000) : Promise.resolve({ data: [], error: null }),
  ]);
  if (mediaRes.error || commentsRes.error || reactionsRes.error) throw new Error('Profile unavailable.');
  // Allow-list media fields immediately (object paths never leave this function) and
  // resolve per-photo privacy whether or not the photo column has been migrated.
  const rawMedia = (mediaRes.data ?? []) as any[];
  // R-rated and unrated videos are listed only for their creator and verified adults (18+).
  const gatedVideo = (m: any) => m.kind === 'video' && reelRatingFromPath(m.object_path) !== 'pg13';
  const adultViewer = tier !== 'owner' && rawMedia.some(gatedVideo) ? await isVerifiedAdult(db, viewerId) : true;
  const mediaRows = rawMedia.filter(m => tier === 'owner' || adultViewer || !gatedVideo(m)).map(m => ({ id: m.id as string, post_id: (m.post_id ?? null) as string | null, kind: m.kind as string, slot: m.slot as string, created_at: m.created_at as string, photo_visibility: effectivePhotoVisibility(m) }));
  const projected = projectForTier(tier, identity.audience, { posts, media: mediaRows, comments: commentsRes.data ?? [], reactions: reactionsRes.data ?? [] });
  // Collectibles: names only, only for cards the owner made public. Never images.
  const cardIds = [...new Set(projected.posts.map(p => p.collectible_id).filter((v): v is string => !!v))];
  const cardsRes = cardIds.length ? await db.from('vault_cards').select('id,name,visibility').in('id', cardIds).eq('user_id', identity.user_id) : { data: [], error: null };
  const cards = (cardsRes.data ?? []).filter(c => c.visibility === 'public').map(c => ({ id: c.id, name: c.name }));
  const unwrap = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => { if (!r.ok) throw r.error; return r.value; };
  const extras = unwrap(await extrasPromise);
  const [communityPosts, pictureAlbum, avatarPostId] = [unwrap(await communityPromise), unwrap(await albumPromise), unwrap(await avatarPostPromise)];
  const wallpaperRow = await wallpaperPromise;
  const wallpaper = wallpaperRow.error ? null : normalizePageWallpaper(wallpaperRow.data?.design, wallpaperUploadPrefix(process.env['SUPABASE_URL']!, 'personal-profile-media', identity.user_id));
  const lookRow = await lookPromise;
  const look = lookRow.error ? null : normalizePersonalLook(lookRow.data?.look);
  return {
    unavailable: false as const, restricted: false, staff_gate: false, locked: false, activity_visible, tier, extras, wallpaper, look,
    identity: { username: identity.username, display_name: identity.display_name, bio: identity.bio, social_links: normalizePersonalLinks((identity as { social_links?: unknown }).social_links) },
    // Explicit allow-listed fields only, whatever the query returned.
    posts: projected.posts.map((p): VisitorPost => ({ id: p.id, caption: String(p.caption ?? ''), audience: p.audience, source: p.source === 'feed' ? 'feed' : 'personal', image_url: typeof p.image_url === 'string' ? p.image_url : null, allow_comments: p.allow_comments !== false, pinned: p.pinned === true, collectible_id: p.collectible_id, created_at: String(p.created_at), activity_kind: text((p as any).activity_kind), activity_source_id: text((p as any).activity_source_id), activity_href: text((p as any).activity_href) })),
    media: projected.media.map(m => ({ id: m.id, post_id: m.post_id, kind: m.kind, slot: m.slot, created_at: (m.created_at ?? null) as string | null })),
    comments: projected.comments.map(c => ({ id: c.id, post_id: c.post_id, content: c.content, created_at: c.created_at })),
    // Viewers learn counts and their own reaction, not who reacted.
    reactions: projected.reactions.map(r => ({ post_id: r.post_id, mine: !!viewerId && r.user_id === viewerId })),
    cards, communityPosts,
    // Earlier profile pictures the member replaced and has not deleted or hidden; only for viewers who may see the profile picture.
    pictureAlbum,
    // The Community post of the profile picture in use, so reactions and comments on it are the same as in the feed.
    avatarPostId,
    nextCursor: posts.length > to - from ? to + 1 : null,
  };
}

/** Independent per-request media authorization: re-reads relationship facts. */
/**
 * staffAccessFor: given only by a Staff Portal request that names its own recorded access; it answers whether that
 * access is open for this member right now. Regular browsing passes nothing, so staff get exactly a member's view.
 */
export async function authorizeMedia(db: Admin, viewerId: string | null, mediaId: string, staffAccessFor?: (ownerId: string) => Promise<boolean>) {
  if (!/^[0-9a-f-]{36}$/i.test(mediaId)) return null;
  const raw = await db.from('personal_social_media').select('*').eq('id', mediaId).maybeSingle();
  if (raw.error || !raw.data) return null;
  const r: any = raw.data;
  const m = { data: { id: r.id as string, user_id: r.user_id as string, post_id: (r.post_id ?? null) as string | null, slot: r.slot as string, kind: r.kind as string, object_path: r.object_path as string, photo_visibility: effectivePhotoVisibility(r) } };
  // The same four facts as before, read together instead of one after another; every rule below is unchanged.
  const [ident, testerHidden, firstTier, post] = await Promise.all([
    db.from('personal_social_identities').select('audience').eq('user_id', m.data.user_id).maybeSingle(),
    testerHiddenFrom(db, viewerId, m.data.user_id),
    relationship(db, viewerId, m.data.user_id),
    m.data.post_id ? db.from('personal_social_posts').select('audience,user_id').eq('id', m.data.post_id).maybeSingle() : Promise.resolve(null),
  ]);
  const identityAudience = mediaIdentityAudience(ident.data, !!ident.error);
  if (!identityAudience) return null;
  if (testerHidden) return null;
  let tier = firstTier;
  // Staff Portal only: the named access must be this staff member's, for this member, open and under 30 minutes idle.
  if (staffAccessFor && viewerId && tier !== 'owner' && tier !== 'blocked' && !canSeeIdentity(tier, identityAudience)) {
    const open = await (db as any).rpc('staff_access_active_for', { _staff: viewerId, _target: m.data.user_id });
    if (!open.error && open.data === true && await staffAccessFor(m.data.user_id).catch(() => false)) tier = 'friend';
  }
  if (!m.data.post_id && m.data.slot === 'avatar' && canSeeProfilePhoto(tier)) return m.data;
  if (tier === 'blocked' || !canSeeIdentity(tier, identityAudience)) return null;
  if (!m.data.post_id) return (PUBLIC_MEDIA_SLOTS as readonly string[]).includes(m.data.slot) ? m.data : null;
  if (!post || post.error || !post.data || post.data.user_id !== m.data.user_id || m.data.slot !== 'post' || !canSeePhoto(tier, m.data.photo_visibility, post.data.audience)) return null;
  // R-rated and unrated videos play only for their creator and verified adults (18+).
  if (m.data.kind === 'video' && tier !== 'owner') {
    const rating = reelRatingFromPath(m.data.object_path);
    if (rating !== 'pg13' && !canWatchRating(rating, { owner: false, adult: await isVerifiedAdult(db, viewerId) })) return null;
  }
  return m.data;
}

/** Visitor comment/reaction writes: authorized here, written with the server client. */
export async function visitorInteract(db: Admin, viewerId: string, postId: string, action: { kind: 'react'; value: boolean } | { kind: 'comment'; content: string }) {
  const post = await db.from('personal_social_posts').select('id,user_id,audience,allow_comments').eq('id', postId).maybeSingle();
  if (!post.data) throw new Error('Story unavailable.');
  if (await testerHiddenFrom(db, viewerId, post.data.user_id)) throw new Error('Story unavailable.');
  const ident = await db.from('personal_social_identities').select('audience').eq('user_id', post.data.user_id).maybeSingle();
  const tier = await relationship(db, viewerId, post.data.user_id);
  const { canInteract } = await import('./personalProfileAudience');
  if (!ident.data || !canSeeIdentity(tier, ident.data.audience) || !canInteract(tier, post.data, action.kind)) throw new Error('Story unavailable.');
  if (action.kind === 'react') {
    const r = action.value ? await db.from('personal_social_reactions').upsert({ post_id: postId, user_id: viewerId }) : await db.from('personal_social_reactions').delete().eq('post_id', postId).eq('user_id', viewerId);
    if (r.error) throw new Error('Unable to save.');
  } else {
    const r = await db.from('personal_social_comments').insert({ post_id: postId, user_id: viewerId, content: action.content });
    if (r.error) throw new Error('Unable to save.');
  }
  return { ok: true };
}
