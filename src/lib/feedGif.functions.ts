import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { feedGifContent, feedGifRatingAllowed } from './feedGif';
export const publishFeedGif = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), gifId: z.string().regex(/^[A-Za-z0-9]{6,40}$/), caption: z.string().max(4800), allowComments: z.boolean() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const key = process.env['GIPHY_API_KEY'];
    if (!key) throw new Error('GIPHY is unavailable. Your draft is unchanged.');
    const url = new URL(`https://api.giphy.com/v1/gifs/${data.gifId}`);
    url.searchParams.set('api_key', key);
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('The GIF could not be verified. Please try again.');
    const payload = await res.json() as { data?: { id?: string; rating?: string } };
    if (payload.data?.id !== data.gifId || !feedGifRatingAllowed(payload.data.rating)) throw new Error('Choose a G, PG or PG-13 GIF.');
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