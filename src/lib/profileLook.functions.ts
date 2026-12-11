import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { publicStoreLogo } from './profileLookAccess';
import { isApprovedPublicStore } from './storeSharing';

/**
 * Visitor-safe storefront branding only. Personal design settings (layout,
 * cover position) are owner-only and read with the owner's own session.
 */
export const getProfileLook = createServerFn({ method: 'GET' })
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: p } = await supabaseAdmin.from('profiles')
      .select('id,username,is_seller,seller_status,store_logo_url').eq('id', data.userId).maybeSingle();
    const { publicStoreLook } = await import('./storeAppearance.server');
    const logo = publicStoreLogo(p);
    // The custom look belongs to approved public stores only; anything else keeps the standard storefront.
    const look = isApprovedPublicStore(p) ? await publicStoreLook(supabaseAdmin, data.userId) : null;
    return { store_logo_url: logo, look };
  });
