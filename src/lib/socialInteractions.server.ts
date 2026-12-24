import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { SocialSource, SocialComment, ReactionSummary, SocialThreadResult } from './socialInteractions';
import { canSeeIdentity, canInteract } from './personalProfileAudience';

export const commentTable = (source: SocialSource) => source === 'feed' ? 'post_comments' : source === 'community' ? 'community_comments' : 'personal_social_comments';
export async function socialAdmin() { return (await import('@/integrations/supabase/client.server')).supabaseAdmin; }

/** Every read AND mutation rechecks the current parent, blocks and personal release gate. */
export async function authorizeSocial(caller: SupabaseClient<Database>, actor: string, source: SocialSource, postId: string, request: Request, writingComment = false) {
  if (source !== 'personal') {
    const r = source === 'feed'
      ? await caller.from('posts').select('*').eq('id', postId).maybeSingle()
      : await caller.from('community_posts').select('*').eq('id', postId).maybeSingle();
    const p = r.data as Record<string, any> | null;
    if (r.error || !p || p['deleted_at']) throw new Error('This post is not available to you.');
    if (source === 'community') {
      const c = await caller.from('communities').select('id').eq('id', p['community_id']).eq('is_official', true).maybeSingle();
      if (c.error || !c.data) throw new Error('Community unavailable.');
    }
    if (writingComment && p['allow_comments'] === false) throw new Error('Comments are turned off.');
    return p;
  }
  const db = await socialAdmin();
  const r = await db.from('personal_social_posts').select('*').eq('id', postId).maybeSingle();
  const p = r.data as Record<string, any> | null;
  if (r.error || !p || p['deleted_at']) throw new Error('Post unavailable.');
  if (p['user_id'] !== actor) {
    const s = await import('./personalProfileVisitor.server');
    s.assertIsolatedPersonalProfile(request);
    const [identity, tier] = await Promise.all([
      db.from('personal_social_identities').select('audience').eq('user_id', p['user_id']).maybeSingle(),
      s.relationship(db, actor, p['user_id']),
    ]);
    if (identity.error || !identity.data || !canSeeIdentity(tier, identity.data.audience) || !canInteract(tier, { audience: p['audience'], allow_comments: p['allow_comments'] }, writingComment ? 'comment' : 'react')) throw new Error('Post unavailable.');
  }
  if (writingComment && p['allow_comments'] === false) throw new Error('Comments are turned off.');
  return p;
}

export async function checkSocialChild(source: SocialSource, postId: string, actor: string, kind: string, targetId: string, post: Record<string, any>) {
  if (kind === 'post') { if (targetId !== postId) throw new Error('Post unavailable.'); return; }
  const db = await socialAdmin();
  if (kind === 'photo') {
    if (source === 'personal') {
      const s = await import('./personalProfileVisitor.server');
      const m = await s.authorizeMedia(db, actor, targetId);
      if (!m || m.post_id !== postId || m.kind !== 'image') throw new Error('Photo unavailable.');
    } else if (targetId !== postId || !post['image_url']) throw new Error('Photo unavailable.');
    return;
  }
  const c = await db.from(commentTable(source)).select('post_id,user_id').eq('id', targetId).maybeSingle();
  if (c.error || !c.data || c.data.post_id !== postId) throw new Error('Comment unavailable.');
  const s = await import('./personalProfileVisitor.server');
  if (await s.relationship(db, actor, c.data.user_id) === 'blocked') throw new Error('Comment unavailable.');
}

// `asMember` is the signed-in member's own connection. Names are looked up through it so the identity rule sees a
// member is asking: asked without one, the rule treats the request as a guest's and hides everyone who is not a
// seller, which showed members' comments under the placeholder name "Collector".
type BlockRows = { data: { blocker_id: string; blocked_id: string }[] | null; error: unknown };
export async function readSocialThread(source: SocialSource, postId: string, actor: string, limit: number, asMember?: { rpc: (fn: 'public_profiles_by_ids', args: { _ids: string[] }) => PromiseLike<{ data: unknown; error: unknown }> }, sharedBlocks?: Promise<BlockRows>) {
  const db = await socialAdmin();
  const [cs, rs, blocks] = await Promise.all([
    db.from(commentTable(source)).select('*', { count: 'exact' }).eq('post_id', postId).order('created_at').order('id').limit(limit),
    db.rpc('social_reaction_summary', { _source: source, _post: postId, _actor: actor }),
    sharedBlocks ?? db.from('user_blocks').select('blocker_id,blocked_id').or(`blocker_id.eq.${actor},blocked_id.eq.${actor}`),
  ]);
  if (cs.error || rs.error || blocks.error) throw new Error('Reactions and comments could not load. Please retry.');
  const hidden = new Set((blocks.data ?? []).map(b => b.blocker_id === actor ? b.blocked_id : b.blocker_id));
  const raw = (cs.data ?? []).filter(c => !hidden.has(c.user_id));
  const ids = [...new Set(raw.map(c => c.user_id))];
  const users: { data: unknown; error: unknown } = !ids.length ? { data: [], error: null } : asMember ? await asMember.rpc('public_profiles_by_ids', { _ids: ids }) : await db.rpc('public_profiles_by_ids', { _ids: ids });
  if (users.error) throw new Error('Comment authors could not load.');
  const names = new Map((users.data as { id: string; username: string | null }[] ?? []).map(p => [p.id, p.username ?? 'Collector']));
  const comments: SocialComment[] = raw.map(c => {
    const r = c as Record<string, any>;
    return { id: r['id'], user_id: r['user_id'], username: names.get(r['user_id']) ?? 'Collector', content: r['content'] ?? r['body'] ?? '', parent_comment_id: r['parent_comment_id'] ?? null, created_at: r['created_at'] };
  });
  let reactions = (rs.data ?? []) as unknown as ReactionSummary[];
  const visibleComments = new Set(comments.map(c => c.id));
  reactions = reactions.filter(r => r.kind !== 'comment' || visibleComments.has(r.target_id));
  if (source === 'personal') {
    const s = await import('./personalProfileVisitor.server');
    const photoIds = [...new Set(reactions.filter(r => r.kind === 'photo').map(r => r.target_id))];
    const photos = await Promise.all(photoIds.map(async id => ({ id, allowed: !!await s.authorizeMedia(db, actor, id) })));
    const allowed = new Set(photos.filter(p => p.allowed).map(p => p.id));
    reactions = reactions.filter(r => r.kind !== 'photo' || allowed.has(r.target_id));
  }
  return { comments, reactions, hasMore: (cs.count ?? 0) > limit };
}
/**
 * Several posts' reactions and comments in one request. Every post is still checked on its own, with the same rule
 * as a single read: a post the reader may not see answers `ok: false` and carries nothing, whatever the others answer.
 * The reader's block list is read once for the whole request.
 */
export async function readSocialThreads(caller: SupabaseClient<Database>, actor: string, items: { source: SocialSource; postId: string; limit: number }[], request: Request): Promise<SocialThreadResult[]> {
  const db = await socialAdmin();
  const blocks: Promise<BlockRows> = Promise.resolve(db.from('user_blocks').select('blocker_id,blocked_id').or(`blocker_id.eq.${actor},blocked_id.eq.${actor}`)).then(r => ({ data: r.data, error: r.error }));
  return Promise.all(items.map(async (item): Promise<SocialThreadResult> => {
    try {
      // The check and the read run together; the read is used only when the check passes.
      const [post, thread] = await Promise.all([
        authorizeSocial(caller, actor, item.source, item.postId, request),
        readSocialThread(item.source, item.postId, actor, item.limit, caller as never, blocks),
      ]);
      return { ok: true, ...thread, owner: post['user_id'] === actor };
    } catch { return { ok: false }; }
  }));
}
export type SocialReactor = { user_id: string; username: string; avatar_url: string | null; reaction: string; kind: string };
/**
 * Who reacted to a post, its picture or its video: shown only to the person who posted it. Everyone else keeps
 * seeing counts only. Members the owner has blocked (or who blocked the owner) are left out, as in the thread.
 */
export async function readSocialReactors(source: SocialSource, postId: string, actor: string, post: Record<string, any>, asMember: { rpc: (fn: 'public_profiles_by_ids', args: { _ids: string[] }) => PromiseLike<{ data: unknown; error: unknown }> }): Promise<SocialReactor[]> {
  if (!post || post['user_id'] !== actor) throw new Error('Only the person who posted this can see who reacted.');
  const db = await socialAdmin();
  const [rows, blocks] = await Promise.all([
    db.from('social_content_reactions').select('user_id,reaction,target_kind').eq('source', source).eq('post_id', postId).in('target_kind', ['post', 'photo']).limit(500),
    db.from('user_blocks').select('blocker_id,blocked_id').or(`blocker_id.eq.${actor},blocked_id.eq.${actor}`),
  ]);
  if (rows.error || blocks.error) throw new Error('Reactions could not load. Please retry.');
  const hidden = new Set((blocks.data ?? []).map(b => b.blocker_id === actor ? b.blocked_id : b.blocker_id));
  const visible = (rows.data ?? []).filter(r => !hidden.has(r.user_id));
  const ids = [...new Set(visible.map(r => r.user_id))];
  const users = ids.length ? await asMember.rpc('public_profiles_by_ids', { _ids: ids }) : { data: [], error: null };
  if (users.error) throw new Error('Reactions could not load. Please retry.');
  const people = new Map((users.data as { id: string; username: string | null; avatar_url: string | null }[] ?? []).map(p => [p.id, p]));
  // A member whose identity the owner may not see is not listed at all, rather than shown under a placeholder name.
  return visible.flatMap(r => { const who = people.get(r.user_id); return who?.username ? [{ user_id: r.user_id, username: who.username, avatar_url: who.avatar_url ?? null, reaction: r.reaction, kind: r.target_kind }] : []; });
}
