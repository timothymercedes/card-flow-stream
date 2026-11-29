import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { personalLookInput } from './personalCustomization';

export const savePersonalLook = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => personalLookInput.parse(input))
  .handler(async ({ data, context }) => {
    if (!context.userId) throw new Error('Sign in to customize your own profile.');
    const patch=personalLookInput.parse(data);
    // No owner ID accepted: every write/read derives ownership from the verified session.
    const result = await context.supabase.from('profiles').update(patch).eq('id', context.userId).select('profile_layout,profile_cover_position').single();
    if (result.error || !result.data) throw new Error(result.error?.message ?? 'Appearance save failed.');
    const read = await context.supabase.from('profiles').select('profile_layout,profile_cover_position').eq('id', context.userId).single();
    if (read.error || !read.data || read.data.profile_layout !== patch.profile_layout || read.data.profile_cover_position !== patch.profile_cover_position) throw new Error('Saved appearance could not be verified.');
    return personalLookInput.parse(read.data);
  });
