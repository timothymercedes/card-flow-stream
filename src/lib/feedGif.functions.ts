import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { feedGifContent } from './feedGif';
export const publishFeedGif = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), gifId: z.string().regex(/^[A-Za-z0-9]{6,40}$/), caption: z.string().max(4800), allowComments: z.boolean() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    // Only a GIF the app's own search (already limited to PG-13) showed this member can be posted; no outside lookup is made here.
    const { gifWasOffered } = await import('./gifs.server');
    if (!(await gifWasOffered(context.userId, data.gifId))) throw new Error('Choose the GIF again from the GIF picker.');
    const { data: profile, error: profileError } = await context.supabase.from('profiles').select('username').eq('id', context.userId).maybeSingle();
    if (profileError || !profile?.username) throw new Error('Your profile could not be loaded.');
    const existing = await context.supabase.from('posts').select('id,user_id').eq('id', data.id).maybeSingle();
    if (existing.error) throw new Error('The post could not be checked.');
    if (existing.data) {
      if (existing.data.user_id !== context.userId) throw new Error('Post unavailable.');
      return { id: data.id };
    }
    const saved = await context.supabase.from('posts').insert({ id: data.id, user_id: context.userId, username: profile.username, caption: feedGifContent(data.caption, data.gifId), allow_comments: data.allowComments });
    if (saved.error) throw new Error('Your GIF could not be posted. Your draft is unchanged.');
    return { id: data.id };
  });