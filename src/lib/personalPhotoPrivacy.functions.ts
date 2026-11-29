import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { photoPrivacyInput, PHOTO_PRIVACY_SETUP } from './personalPhotoPrivacy';

export const savePersonalPhotoPrivacy = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => photoPrivacyInput.parse(input))
  .handler(async ({ data, context }) => {
    data = photoPrivacyInput.parse(data);
    if (!context.userId) throw new Error('Sign in to change your own photo privacy.');
    const db = context.supabase as any;
    // No direct UPDATE or admin bypass: the unapplied RPC verifies current owner
    // and changes only this photo. Missing schema/RPC fails closed.
    const result = await db.rpc('set_personal_photo_visibility', { _media_id: data.id, _visibility: data.photo_visibility });
    if (result.error) throw new Error(PHOTO_PRIVACY_SETUP);
    const read = await db.from('personal_social_media').select('id,user_id,post_id,slot,kind,photo_visibility')
      .eq('id', data.id).eq('user_id', context.userId).maybeSingle();
    if (read.error || !read.data || read.data.kind !== 'image' || read.data.slot !== 'post' || !read.data.post_id || read.data.photo_visibility !== data.photo_visibility) {
      throw new Error('Photo privacy could not be verified. Refresh before trying again.');
    }
    return { id: read.data.id as string, photo_visibility: data.photo_visibility };
  });