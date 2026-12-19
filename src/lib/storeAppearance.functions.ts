import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { readMyStoreDesign, writeStoreDesign } from './storeAppearance.server';

/** The signed-in owner's store design: published look, private draft, store details and listings they may feature. */
export const getMyStoreDesign = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!context.userId) throw new Error('Sign in to customize your own store.');
    return readMyStoreDesign(context.supabase, context.userId);
  });

/** Saves a private draft or publishes it. The store is always the caller's own; no seller id is accepted. */
export const saveStoreDesign = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ draft: z.record(z.string(), z.unknown()), publish: z.boolean(), announce: z.boolean().optional() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    if (!context.userId) throw new Error('Sign in to customize your own store.');
    const saved = await writeStoreDesign(context.supabase, context.userId, data.draft, data.publish, data.announce === true);
    if (data.publish) {
      // A replaced logo or banner stays in the seller's Photos. The design is already published, so this never fails it.
      try { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); const { syncCurrentPicture } = await import('./memberPhotoAlbum.server'); await syncCurrentPicture(supabaseAdmin, context.userId); } catch { /* Photos repeats this the next time it is opened */ }
    }
    return saved;
  });

/** Discards the private draft and keeps what shoppers see. */
export const discardStoreDraft = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!context.userId) throw new Error('Sign in to customize your own store.');
    const { error } = await context.supabase.rpc('store_appearance_save' as never, { _draft: null } as never);
    if (error) throw new Error('Your draft could not be discarded. Please try again.');
    return { ok: true };
  });
