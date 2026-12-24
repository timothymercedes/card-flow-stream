import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { socialTarget, reactionInput, commentInput } from './socialInteractions';

export const getSocialThread = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => socialTarget.extend({ limit: z.number().int().min(100).max(2000).default(100) }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    const post = await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest());
    const thread = await s.readSocialThread(data.source, data.postId, context.userId, data.limit, context.supabase as never);
    // The person who posted may open the list of who reacted; everyone else sees counts only.
    return { ...thread, owner: post['user_id'] === context.userId };
  });
/** Reactions and comments for several posts at once; each post is checked separately on the server. */
export const getSocialThreads = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ items: z.array(socialTarget.extend({ limit: z.number().int().min(100).max(2000).default(100) })).min(1).max(20) }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    return s.readSocialThreads(context.supabase, context.userId, data.items, getRequest());
  });
export const getSocialReactors = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => socialTarget.parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    const post = await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest());
    return s.readSocialReactors(data.source, data.postId, context.userId, post, context.supabase as never);
  });
export const setSocialReaction = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => reactionInput.parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    const post = await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest());
    await s.checkSocialChild(data.source, data.postId, context.userId, data.kind, data.targetId, post);
    const db = await s.socialAdmin();
    const r = await db.rpc('social_apply_action', { _source: data.source, _post: data.postId, _actor: context.userId, _action: 'react', _kind: data.kind, _target: data.targetId, ...(data.reaction ? { _reaction: data.reaction } : {}) });
    if (r.error) throw new Error('Reaction could not be saved. Please retry.');
    if (data.reaction && data.kind === 'post') await notifyPostOwner(context.userId, post, 'reaction', data.source);
    return { ok: true };
  });
export const addSocialComment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => commentInput.parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    const post = await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest(), true);
    if (data.parentId) await s.checkSocialChild(data.source, data.postId, context.userId, 'comment', data.parentId, post);
    const db = await s.socialAdmin();
    const r = await db.rpc('social_apply_action', { _source: data.source, _post: data.postId, _actor: context.userId, _action: 'comment', _content: data.content, ...(data.parentId ? { _parent: data.parentId } : {}) });
    if (r.error) throw new Error('Comment could not be sent. Please retry.');
    await notifyPostOwner(context.userId, post, 'comment', data.source);
    return { id: r.data };
  });
export const changeSocialComment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => socialTarget.extend({ id: z.string().uuid(), action: z.enum(['edit_comment', 'delete_comment']), content: z.string().trim().min(1).max(2000).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest());
    if (data.action === 'edit_comment' && !data.content) throw new Error('Write a comment first.');
    const db = await s.socialAdmin();
    const r = await db.rpc('social_apply_action', { _source: data.source, _post: data.postId, _actor: context.userId, _action: data.action, _target: data.id, ...(data.content ? { _content: data.content } : {}) });
    if (r.error) throw new Error('Only the author can change this comment.');
    return { ok: true };
  });
// Optional push/email/text for the post's owner; never allowed to fail the comment or reaction itself.
async function notifyPostOwner(actor: string, post: unknown, event: 'comment' | 'reaction', source: string) {
  try {
    const owner = (post as Record<string, any> | null)?.['user_id'];
    if (typeof owner !== 'string') return;
    const { notifyPostActivity } = await import('./commNotify.server');
    await notifyPostActivity(actor, owner, event, source === 'community' ? '/communities' : '/feed');
  } catch (e) { console.error('post activity alert failed', (e as Error)?.message); }
}
