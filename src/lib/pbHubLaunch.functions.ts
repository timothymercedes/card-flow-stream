import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

export const getPbHubPublicStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const { callerClient } = await import('./vaultPublic.server');
  const { data, error } = await callerClient(null).db.rpc('pb_hub_public_open');
  return { enabled: !error && data === true };
});
async function ownerCheck(db: any, userId: string) {
  const [role, code] = await Promise.all([db.rpc('has_role', { _user_id: userId, _role: 'owner' }), db.rpc('staff_code_unlocked')]);
  if (role.error || code.error || role.data !== true || code.data !== true) throw new Error('Owner access and personal code required.');
}
export const getPbHubOwnerStatus = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await ownerCheck(context.supabase, context.userId);
  const { data, error } = await context.supabase.from('pb_hub_launch').select('enabled,phase2_ready,changed_at').eq('id', true).single();
  if (error) throw new Error('PB Store launch settings could not load.');
  const stock = await context.supabase.from('listings').select('id', { head: true, count: 'exact' }).eq('channel', 'pb_store').eq('visibility', 'public').eq('is_demo', false).is('closed_at', null).gt('expires_at', new Date().toISOString()).gt('quantity', 0).gt('buy_now_price', 0);
  return { enabled: data.enabled, phase2Ready: data.phase2_ready, stocked: !stock.error && (stock.count ?? 0) > 0 };
});
export const setPbHubLaunch = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ enabled: z.boolean() }).parse(d)).handler(async ({ context, data }) => {
    await ownerCheck(context.supabase, context.userId);
    const result = await context.supabase.rpc('pb_hub_set_launch', { _enabled: data.enabled, _phase2_ready: false });
    if (result.error) throw new Error('PB Store cannot open until stocked inventory and Phase 2 configuration are approved.');
    return { enabled: result.data === true };
  });
