import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { socialTarget, reactionInput, commentInput } from './socialInteractions';

export const getSocialThread = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => socialTarget.extend({ limit: z.number().int().min(100).max(2000).default(100) }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import('./socialInteractions.server');
    await s.authorizeSocial(context.supabase, context.userId, data.source, data.postId, getRequest());
    return s.readSocialThread(data.source, data.postId, context.userId, data.limit);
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