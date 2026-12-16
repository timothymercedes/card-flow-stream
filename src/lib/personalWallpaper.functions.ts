import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { normalizePageWallpaper, wallpaperUploadPrefix } from './pageWallpaper';

export const savePersonalWallpaper = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ design: z.record(z.string(), z.unknown()).nullable() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    if (!context.userId) throw new Error('Sign in to customize your profile.');
    if (data.design === null) {
      const removed = await context.supabase.from('personal_wallpapers').delete().eq('user_id', context.userId).select('user_id');
      if (removed.error) throw new Error('Your wallpaper could not be removed. Please try again.');
      return { design: null };
    }
    const prefix = wallpaperUploadPrefix(process.env['SUPABASE_URL']!, 'personal-profile-media', context.userId);
    const design = normalizePageWallpaper(data.design, prefix);
    if (!design) throw new Error('Choose a gallery wallpaper or upload a photo from your device.');
    const saved = await context.supabase.from('personal_wallpapers').upsert({ user_id: context.userId, design, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).select('design,updated_at').single();
    if (saved.error) throw new Error('Your wallpaper could not be saved. Please try again.');
    const verified = normalizePageWallpaper(saved.data.design, prefix);
    if (JSON.stringify(verified) !== JSON.stringify(design)) throw new Error('Your wallpaper could not be verified. Please try again.');
    return { design: verified, updatedAt: saved.data.updated_at as string };
  });

export const getMyPersonalWallpaper = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!context.userId) throw new Error('Sign in to customize your profile.');
    const row = await context.supabase.from('personal_wallpapers').select('design,updated_at').eq('user_id', context.userId).maybeSingle();
    if (row.error) throw new Error('Your wallpaper could not be loaded.');
    const prefix = wallpaperUploadPrefix(process.env['SUPABASE_URL']!, 'personal-profile-media', context.userId);
    return { design: normalizePageWallpaper(row.data?.design, prefix), updatedAt: (row.data?.updated_at as string | undefined) ?? null };
  });
