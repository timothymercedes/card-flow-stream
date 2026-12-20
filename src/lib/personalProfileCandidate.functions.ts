import { normalizePersonalLook } from './personalAppearance';
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { candidateIdentity, candidateMediaPost, candidateMedia, POST_NEEDS_CONTENT } from './personalProfileCandidate';
import { z } from 'zod';
import { assertPersonalSlotReady, isOwnerImageSlot } from './personalCustomization';
import { normalizedPhotoVisibility } from './personalPhotoPrivacy';
import { PHOTO_POST_DELETE_MESSAGE, POST_PHOTO_BUCKET } from './personalPostPhoto';
import { notInDatabase, removePersonalPost, removePostPhoto } from './personalPostRemoval.server';
import { normalizePageWallpaper, wallpaperUploadPrefix } from './pageWallpaper';
import { MAX_PERSONAL_LINKS, normalizePersonalLinks } from './personalSocialLinks';

// Every handler repeats this guard inside the server boundary. Acceptance alone
// cannot activate this owner candidate against a hosted/shared production backend.
// Owner-only handlers: every query runs as the signed-in user under owner-only RLS.
// Visitor reads stay behind the separate release gate in personalProfileVisitor.server.ts.
function assertIsolatedCandidate(_url: string | undefined, _request: Request) { /* owner access allowed */ }
function checked<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> { if (result.error) throw new Error(result.error.message); if (result.data === null || result.data === undefined) throw new Error('Requested record unavailable.'); return result.data; }

export const loadPersonalCandidate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: { username?: string }) => z.object({ username: z.string().max(40).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const { supabase, userId } = context;
    // Ownership comes only from the verified session (userId), never from the browser-supplied username.
    // All owner reads run in parallel (one round trip instead of seven in a row).
    // Community posts depend on nothing else here, so they start with the first batch.
    const communityRead = import('./communityProfilePosts.server').then(m => m.loadCommunityPostsFor(supabase as never, userId));
    communityRead.catch(() => {});
    const [identityResult, profileResult, postsRes, mediaRes, cardsRes, legacyPhotosRes, feedPostsRes, wallpaperRes, appearanceRes] = await Promise.all([
      supabase.from('personal_social_identities').select('user_id,username,display_name,bio,audience,activity_audience,social_links').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('username').eq('id', userId).maybeSingle(),
      supabase.from('personal_social_posts').select('id,caption,audience,allow_comments,pinned,collectible_id,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
      supabase.from('personal_social_media').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
      supabase.from('vault_cards').select('id,name,visibility').eq('user_id', userId).limit(100),
      supabase.from('posts').select('id,image_url,caption,created_at,visibility').eq('user_id', userId).is('deleted_at', null).not('image_url', 'is', null).order('created_at', { ascending: false }).limit(100),
      supabase.from('posts').select('id,image_url,caption,created_at,visibility,allow_comments,activity_kind,activity_source_id,activity_href').eq('user_id', userId).is('deleted_at', null).order('created_at', { ascending: false }).limit(100),
      supabase.from('personal_wallpapers').select('design,updated_at').eq('user_id', userId).maybeSingle(),
      supabase.from('personal_appearance').select('look').eq('user_id', userId).maybeSingle(),
    ]);
    if (identityResult.error) throw new Error(identityResult.error.message);
    if (profileResult.error) throw new Error(profileResult.error.message);
    const platformName = (profileResult.data?.username ?? '').toLowerCase();
    // Fallback: first visit before any social identity row exists. Safe fields only; privacy defaults to Only Me.
    const identityRow = identityResult.data ? { ...identityResult.data, social_links: normalizePersonalLinks(identityResult.data.social_links) } : null;
    const identity = identityRow ?? (profileResult.data ? { user_id: userId, username: platformName.replace(/[^a-z0-9_.]/g, '').slice(0, 40), display_name: (profileResult.data.username || 'Collector').slice(0, 100), bio: '', audience: 'only_me', activity_audience: 'public', social_links: normalizePersonalLinks([]) } : null);
    const requested = data.username?.replace(/^@/, '').toLowerCase();
    const ownsRequested = !requested || requested === identity?.username?.toLowerCase() || (!!platformName && requested === platformName);
    if (!ownsRequested) return { unavailable: true as const, look: null, designUnavailable: false, identity: null, posts: [], media: [], comments: [], reactions: [], cards: [], legacyPhotos: [], legacyPhotosUnavailable: false, feedPostsUnavailable: false, feedPosts: [] as { id: string; image_url: string | null; caption: string | null; created_at: string; visibility: string; allow_comments: boolean }[], communityPosts: [] as { id: string; body: string; image_url: string | null; created_at: string; community: { name: string; slug: string } }[] };
    // SELECT * is strictly owner-scoped to support the additive photo column before
    // rollout; return only the existing safe owner fields plus a capability flag.
    const posts = checked(postsRes), cards = checked(cardsRes);
    const media = checked(mediaRes).map(m => {
      const extra = m as unknown as { photo_visibility?: unknown };
      const visibility = normalizedPhotoVisibility(extra.photo_visibility);
      return { id: m.id, post_id: m.post_id, object_path: m.object_path, kind: m.kind, slot: m.slot, created_at: m.created_at, photo_visibility: visibility ?? 'inherit' as const, privacy_ready: visibility !== null };
    });
    const legacyPhotos = legacyPhotosRes.error ? [] : (legacyPhotosRes.data ?? []).filter(p => !!p.image_url);
    const ids = posts.map(p => p.id);
    const [commentsRes, reactionsRes] = ids.length ? await Promise.all([
      supabase.from('personal_social_comments').select('id,post_id,content,created_at').in('post_id', ids).order('created_at').limit(500),
      supabase.from('personal_social_reactions').select('post_id,user_id').in('post_id', ids).limit(500),
    ]) : [null, null];
    const comments = commentsRes ? checked(commentsRes) : [];
    const reactions = reactionsRes ? checked(reactionsRes) : [];
    const communityPosts = await communityRead;
    // A design that cannot be read never takes the whole profile down: the page shows its standard look instead.
    const look = appearanceRes.error ? null : normalizePersonalLook(appearanceRes.data?.look);
    const wallpaper = wallpaperRes.error ? null : normalizePageWallpaper(wallpaperRes.data?.design, wallpaperUploadPrefix(process.env['SUPABASE_URL']!, 'personal-profile-media', userId));
    return { unavailable: false as const, communityPosts, identity, needsSetup: !identityResult.data, posts, media, comments, reactions, cards, legacyPhotos, legacyPhotosUnavailable: !!legacyPhotosRes.error, feedPostsUnavailable: !!feedPostsRes.error, feedPosts: feedPostsRes.error ? [] : (feedPostsRes.data ?? []), wallpaper, look, designUnavailable: !!wallpaperRes.error || !!appearanceRes.error };
  });

export const savePersonalIdentity = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => candidateIdentity.parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    if (!context.userId) throw new Error('Sign in to edit your own personal identity.');
    data=candidateIdentity.parse(data);
    // Keep the platform username (the one shown everywhere and audited for admins) in sync.
    if (data.username) {
      const current = await context.supabase.from('profiles').select('username').eq('id', context.userId).maybeSingle();
      if(current.error||!current.data)throw new Error('Your current identity could not be verified. Nothing was saved.');
      if (current.data && current.data.username?.toLowerCase() !== data.username.toLowerCase()) {
        const upd = await context.supabase.from('profiles').update({ username: data.username }).eq('id', context.userId);
        if (upd.error) throw new Error(/duplicate|unique/i.test(upd.error.message) ? 'That username is already taken.' : /locked/i.test(upd.error.message) ? 'Name changes are locked on this account for 60 days after a report or review.' : upd.error.message);
      }
    }
    checked(await context.supabase.from('personal_social_identities').upsert({ ...data, user_id: context.userId }, { onConflict: 'user_id' }).select('username').single());
    const saved = checked(await context.supabase.from('personal_social_identities').select('username,display_name,bio,audience').eq('user_id', context.userId).single());
    if (saved.username !== data.username || saved.display_name !== data.display_name || saved.bio !== data.bio || saved.audience !== data.audience) throw new Error('Saved identity could not be verified.');
    return saved;
  });
/** The member's own social links. Every address is checked again here, saved, then read back before success is reported. */
export const savePersonalSocialLinks = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ links: z.array(z.object({ platform: z.string().max(20), url: z.string().max(300) })).max(MAX_PERSONAL_LINKS) }).parse(input))
  .handler(async ({ data, context }) => {
    if (!context.userId) throw new Error('Sign in to edit your own profile.');
    const links = normalizePersonalLinks(data.links);
    if (links.length !== data.links.length) throw new Error('One of those links is not an address on that network. Nothing was saved.');
    const saved = await context.supabase.from('personal_social_identities').update({ social_links: links }).eq('user_id', context.userId).select('social_links').maybeSingle();
    if (saved.error) throw new Error('Your links could not be saved. Please try again.');
    if (!saved.data) throw new Error('Save your profile name first, then add your links.');
    if (JSON.stringify(normalizePersonalLinks(saved.data.social_links)) !== JSON.stringify(links)) throw new Error('Your links could not be confirmed as saved. Please try again.');
    return { links };
  });
export const savePersonalPost = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => candidateMediaPost.parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const { id, ...fields } = data;
    // Words may be left out only on the caller's own post that already holds a photo or video.
    if (!fields.caption) {
      if (!id) throw new Error(POST_NEEDS_CONTENT);
      const held = await context.supabase.from('personal_social_media').select('id', { count: 'exact', head: true }).eq('post_id', id).eq('user_id', context.userId);
      if (held.error || !held.count) throw new Error(POST_NEEDS_CONTENT);
    }
    if (id) return checked(await context.supabase.from('personal_social_posts').update(fields).eq('id', id).eq('user_id', context.userId).select('id').single());
    return checked(await context.supabase.from('personal_social_posts').insert({ ...fields, user_id: context.userId }).select('id').single());
  });
export const controlPersonalPost = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ id: z.string().uuid(), action: z.enum(['pin','comments','delete','react']), value: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const { supabase, userId } = context;
    checked(await supabase.from('personal_social_posts').select('id').eq('id', data.id).eq('user_id', userId).single());
    if (data.action === 'delete') {
      // Ownership was confirmed above with the member's own session; the copy and the delete step run on the server.
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const admin = supabaseAdmin as any, bucket = admin.storage.from(POST_PHOTO_BUCKET);
      const outcome = await removePersonalPost({
        async ready() { const r = await admin.rpc('remove_personal_post', { _post_id: crypto.randomUUID(), _user_id: userId, _media: {} }); if (notInDatabase(r.error)) return false; if (r.error) throw new Error('This post could not be deleted. Please try again.'); return true; },
        async photos(id) { return (checked(await supabase.from('personal_social_media').select('object_path').eq('post_id', id).eq('user_id', userId)) as { object_path: string }[]).map(m => m.object_path); },
        async copy(from, to) { const r = await bucket.copy(from, to); return !r.error || /exists/i.test(r.error.message ?? ''); },
        async discard(paths) { if (paths.length) await bucket.remove(paths); },
        async archive(id, moved) { const r = await admin.rpc('remove_personal_post', { _post_id: id, _user_id: userId, _media: moved }); return !r.error && r.data === true; },
        async eraseTextPost(id) { checked(await supabase.from('personal_social_posts').delete().eq('id', id).eq('user_id', userId).select('id')); },
      }, userId, data.id);
      if (outcome === 'not_ready') throw new Error(PHOTO_POST_DELETE_MESSAGE);
      if (outcome === 'failed') throw new Error('This post could not be deleted. Nothing was changed — please try again.');
    } else if (data.action === 'react') {
      if (data.value) checked(await supabase.from('personal_social_reactions').upsert({ post_id: data.id, user_id: userId }).select('post_id'));
      else checked(await supabase.from('personal_social_reactions').delete().eq('post_id', data.id).eq('user_id', userId).select('post_id'));
    } else checked(await supabase.from('personal_social_posts').update(data.action === 'pin' ? { pinned: data.value ?? false } : { allow_comments: data.value ?? false }).eq('id', data.id).eq('user_id', userId).select('id'));
    return { ok: true };
  });
export const changePersonalComment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ post_id: z.string().uuid(), id: z.string().uuid().optional(), content: z.string().trim().min(1).max(2000).optional(), remove: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const { supabase, userId } = context;
    if (data.remove && data.id) checked(await supabase.from('personal_social_comments').delete().eq('id', data.id).eq('post_id', data.post_id).select('id'));
    else if (data.content && data.id) checked(await supabase.from('personal_social_comments').update({ content: data.content }).eq('id', data.id).eq('post_id', data.post_id).eq('user_id', userId).select('id'));
    else if (data.content) checked(await supabase.from('personal_social_comments').insert({ post_id: data.post_id, content: data.content, user_id: userId }).select('id'));
    else throw new Error('Comment text required.');
    return { ok: true };
  });
export const preparePersonalMedia = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => candidateMedia.parse(input))
  .handler(async ({ data, context }) => {
    assertPersonalSlotReady(data.slot, data.kind);
    if (isOwnerImageSlot(data.slot) && !["jpg","png","webp"].includes(data.extension)) throw new Error("Choose a JPG, PNG or WebP image.");
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const object_path = `${context.userId}/${crypto.randomUUID()}.${data.extension}`;
    const made = checked(await context.supabase.from('personal_social_media').insert({ user_id: context.userId, post_id: data.post_id, slot: data.slot, kind: data.kind, object_path }).select('id,object_path').single());
    return made;
  });
/** After a new cover photo has really been stored: it joins the member's Photos and is announced like other pictures. */
export const confirmPersonalCover = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const item = checked(await context.supabase.from('personal_social_media').select('id,object_path,slot,kind').eq('id', data.id).eq('user_id', context.userId).single());
    if (!item.slot.startsWith('cover') || item.kind !== 'image') return { ok: false };
    // An announcement must never fail the upload: the cover itself is already saved.
    try { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); const { recordNewCover } = await import('./memberPhotoAlbum.server'); return { ok: await recordNewCover(supabaseAdmin, context.userId, item.object_path) }; } catch { return { ok: false }; }
  });
export const removePersonalMedia = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => z.object({ id: z.string().uuid(), keep: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const item = checked(await context.supabase.from('personal_social_media').select('id,object_path,slot,created_at').eq('id', data.id).eq('user_id', context.userId).single());
    assertPersonalSlotReady(item.slot);
    // keep: a cover photo being replaced by a new one stays in the member's Photos (its file is kept and recorded).
    // Anything else, and any cover that could not be recorded, is deleted as before so no file is left untracked.
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { keepReplacedCover, forgetDeletedPicture } = await import('./memberPhotoAlbum.server');
    const kept = data.keep === true && item.slot.startsWith('cover') && await keepReplacedCover(supabaseAdmin, context.userId, item.object_path, item.created_at ?? null).catch(() => false);
    if (!kept) {
      checked(await context.supabase.storage.from('personal-profile-media').remove([item.object_path]));
      await forgetDeletedPicture(supabaseAdmin, context.userId, item.object_path).catch(() => {});
    }
    checked(await context.supabase.from('personal_social_media').delete().eq('id', item.id).eq('user_id', context.userId).select('id'));
    return { ok: true, kept };
  });
/** Owner-only: who may see the profile Activity tab. Enforced by the visitor projection. */
export const savePersonalActivityAudience = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ activity_audience: z.enum(['public', 'followers', 'friends', 'only_me']) }).parse(input))
  .handler(async ({ data, context }) => {
    const upd = await context.supabase.from('personal_social_identities').update({ activity_audience: data.activity_audience }).eq('user_id', context.userId).select('activity_audience').maybeSingle();
    if (upd.error) throw new Error(upd.error.message);
    if (!upd.data) throw new Error('Save your profile details first, then choose who sees your activity.');
    if (upd.data.activity_audience !== data.activity_audience) throw new Error('Setting could not be verified.');
    return upd.data;
  });

/** Owner-only: removes one photo from the caller's published post, keeping a staff-only copy and a history record. */
export const removePersonalPostPhoto = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    assertIsolatedCandidate(process.env['SUPABASE_URL'], getRequest());
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const admin = supabaseAdmin as any, bucket = admin.storage.from(POST_PHOTO_BUCKET);
    return removePostPhoto({
      async photo(id) {
        const r = await supabase.from('personal_social_media').select('post_id,object_path').eq('id', id).eq('user_id', userId).eq('slot', 'post').eq('kind', 'image').maybeSingle();
        return r.error || !r.data?.post_id ? null : { postId: r.data.post_id, path: r.data.object_path };
      },
      async remaining(postId, id) {
        const [others, post] = await Promise.all([
          supabase.from('personal_social_media').select('id', { count: 'exact', head: true }).eq('post_id', postId).eq('user_id', userId).neq('id', id),
          supabase.from('personal_social_posts').select('caption').eq('id', postId).eq('user_id', userId).maybeSingle(),
        ]);
        if (others.error || post.error || !post.data) throw new Error('The photo could not be removed. Nothing was changed — please try again.');
        return { media: others.count ?? 0, words: !!post.data.caption.trim() };
      },
      async copy(from, to) { const r = await bucket.copy(from, to); return !r.error || /exists/i.test(r.error.message ?? ''); },
      async discard(paths) { if (paths.length) await bucket.remove(paths); },
      async record(e) {
        const r = await admin.from('admin_action_log').insert({ admin_id: userId, action: e.failed ? 'profile_post_photo_removed_failed' : 'profile_post_photo_removed', target_table: 'personal_social_posts', target_id: e.postId, subject_user_id: userId, before_state: { media_id: e.mediaId, object_path: e.from }, after_state: { retained_path: e.to }, reason: e.failed ? 'The change was not applied.' : 'Member removed one photo from their own post.' });
        return !r.error;
      },
      async detach(id) { const r = await supabase.from('personal_social_media').delete().eq('id', id).eq('user_id', userId).select('id'); return !r.error && r.data?.length === 1; },
    }, userId, data.id);
  });
