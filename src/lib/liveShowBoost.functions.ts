import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

async function hasRole(supabase: any, userId: string, role: 'owner' | 'admin') {
  const { data, error } = await supabase.rpc('has_role', { _user_id: userId, _role: role });
  if (error) throw new Error('Your staff access could not be verified.');
  return data === true;
}

export const getLiveShowBoostSettingsFn = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [owner, admin] = await Promise.all([hasRole(context.supabase, context.userId, 'owner'), hasRole(context.supabase, context.userId, 'admin')]);
    if (!owner && !admin) throw new Error('Staff access required.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin.from('live_show_boost_settings').select('allowance_per_week,duration_minutes,updated_at').eq('id', true).maybeSingle();
    if (error || !data) throw new Error('Live-show settings could not load.');
    return data;
  });

export const setLiveShowBoostSettingsFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ allowance: z.number().int().min(1).max(10), durationMinutes: z.number().int().min(5).max(240) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    if (!await hasRole(context.supabase, context.userId, 'owner')) throw new Error('Only the Owner can change these values.');
    const { error } = await context.supabase.rpc('owner_set_live_show_boost_settings', { _allowance: data.allowance, _duration_minutes: data.durationMinutes });
    if (error) throw new Error('Live-show settings could not be saved.');
    return { ok: true };
  });
