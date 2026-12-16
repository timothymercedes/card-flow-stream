import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { wallpaperUploadPrefix } from './pageWallpaper';
import { normalizePersonalDesign, normalizePersonalLook } from './personalAppearance';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const prefixFor = (userId: string) => wallpaperUploadPrefix(process.env['SUPABASE_URL']!, 'personal-profile-media', userId);

/** The owner's published profile design and any unpublished draft. Ownership comes only from the verified session. */
export const getMyPersonalAppearance = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!context.userId) throw new Error('Sign in to customize your profile.');
    const row = await context.supabase.from('personal_appearance').select('look,draft,draft_saved_at,published_at').eq('user_id', context.userId).maybeSingle();
    if (row.error) throw new Error('Your profile design could not be loaded.');
    return {
      look: normalizePersonalLook(row.data?.look),
      draft: normalizePersonalDesign(row.data?.draft, prefixFor(context.userId)),
      draftSavedAt: row.data?.draft_saved_at ?? null, publishedAt: row.data?.published_at ?? null,
    };
  });

/**
 * Save Draft keeps the whole design privately (nothing on the profile changes). Publish Changes writes the look,
 * the header layout and cover position, and the wallpaper, then reads each one back; it reports success only when
 * every part read back equals what was sent, so a confirmation always means the design is really saved.
 */
export const savePersonalAppearance = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ design: z.record(z.string(), z.unknown()), publish: z.boolean() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    if (!userId) throw new Error('Sign in to customize your profile.');
    const prefix = prefixFor(userId);
    const design = normalizePersonalDesign(data.design, prefix);
    if (!design) throw new Error('This design could not be read. Nothing was saved.');
    const sent = data.design['wallpaper'];
    if (sent && !design.wallpaper) throw new Error('That background picture cannot be used. Choose a gallery background or upload a photo from your device. Nothing was saved.');
    const now = new Date().toISOString();
    const db = context.supabase;

    if (!data.publish) {
      const saved = await db.from('personal_appearance').upsert({ user_id: userId, draft: design, draft_saved_at: now, updated_at: now }, { onConflict: 'user_id' }).select('draft,draft_saved_at').single();
      if (saved.error || !same(normalizePersonalDesign(saved.data?.draft, prefix), design)) throw new Error('Your draft could not be saved. Please try again.');
      return { published: false as const, design, savedAt: saved.data.draft_saved_at as string };
    }

    const failed: string[] = [];
    const header = await db.from('profiles').update({ profile_layout: design.layout, profile_cover_position: design.focal }).eq('id', userId).select('profile_layout,profile_cover_position').single();
    if (header.error || header.data?.profile_layout !== design.layout || Number(header.data?.profile_cover_position) !== design.focal) failed.push('header layout');

    if (design.wallpaper) {
      const wall = await db.from('personal_wallpapers').upsert({ user_id: userId, design: design.wallpaper, updated_at: now }, { onConflict: 'user_id' }).select('design').single();
      if (wall.error || !same(normalizePersonalDesign({ look: {}, wallpaper: wall.data?.design }, prefix)?.wallpaper, design.wallpaper)) failed.push('background picture');
    } else {
      const gone = await db.from('personal_wallpapers').delete().eq('user_id', userId);
      const left = await db.from('personal_wallpapers').select('user_id').eq('user_id', userId).maybeSingle();
      if (gone.error || left.error || left.data) failed.push('background picture');
    }

    // The draft is cleared only when everything else was published, so unpublished work is never lost.
    const look = await db.from('personal_appearance').upsert({ user_id: userId, look: design.look, published_at: now, updated_at: now, ...(failed.length ? {} : { draft: null, draft_saved_at: null }) }, { onConflict: 'user_id' }).select('look').single();
    if (look.error || !same(normalizePersonalLook(look.data?.look), design.look)) failed.push('header design');

    if (failed.length) throw new Error(`Not everything was published: ${failed.join(', ')} could not be saved. Your other changes are saved; please try Publish Changes again.`);
    return { published: true as const, design, savedAt: now };
  });
