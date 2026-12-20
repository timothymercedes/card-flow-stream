import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Brings the signed-in member's profile-picture album up to date with the picture in use now. */
export const syncProfilePictureAlbum = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { syncCurrentPicture, sealHiddenPictures } = await import('./memberPhotoAlbum.server');
    const result = await syncCurrentPicture(supabaseAdmin, context.userId);
    // A picture that is hidden (also one removed without a replacement) leaves public storage.
    const closed = await sealHiddenPictures(supabaseAdmin, context.userId);
    return { ...result, changed: result.changed + closed };
  });

/** The signed-in member deletes one of their own earlier pictures. */
export const deleteAlbumPicture = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { removeAlbumPicture } = await import('./memberPhotoAlbum.server');
    return removeAlbumPicture(supabaseAdmin, context.userId, data.id);
  });

/** The signed-in member hides or shows one of their own earlier pictures. Hiding also closes its direct address. */
export const setAlbumPictureVisibility = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), visibility: z.enum(['public', 'private']) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { setAlbumPictureVisibility: change } = await import('./memberPhotoAlbum.server');
    return change(supabaseAdmin, context.userId, data.id, data.visibility);
  });
