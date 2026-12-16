import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const runAuctionRecoverySweep = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const roles = await Promise.all((['owner', 'admin'] as const).map(role => context.supabase.rpc('has_role', { _user_id: context.userId, _role: role })));
    if (roles.some(result => result.error) || !roles.some(result => result.data)) throw new Error('Admins only.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin.rpc('sweep_stuck_auctions');
    if (error) throw new Error('Auction recovery could not run. Please try again.');
    return data as { finalized: number; rearmed: number; errors: number };
  });
