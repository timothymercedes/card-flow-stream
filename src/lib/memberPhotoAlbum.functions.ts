import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Brings the signed-in member's profile-picture album up to date with the picture in use now. */
export const syncProfilePictureAlbum = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { syncCurrentPicture } = await import('./memberPhotoAlbum.server');
    return syncCurrentPicture(supabaseAdmin, context.userId);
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
