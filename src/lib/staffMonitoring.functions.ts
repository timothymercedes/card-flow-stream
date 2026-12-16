import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { ownerMonitoringAllowed } from './staffMonitoring';

const input = z.object({ page: z.number().int().min(0).max(100000).default(0), since: z.string().datetime().optional(), until: z.string().datetime().optional(), staffId: z.string().uuid().optional(), name: z.string().trim().max(100).optional(), role: z.enum(['owner','admin','moderator','support']).optional() });
export const readOwnerStaffActivity = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => input.parse(value ?? {}))
  .handler(async ({ data, context }) => {
    // Caller-scoped role check happens BEFORE any audit access. No privileged client is used.
    const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'owner' });
    if (!ownerMonitoringAllowed(role.data === true, !!role.error)) throw new Error('Access denied. Owner account required.');
    // The history is also protected by the personal staff access code (database policy); say so instead of showing an empty list.
    const unlocked = await context.supabase.rpc('staff_code_unlocked');
    if (unlocked.error || unlocked.data !== true) throw new Error('Enter your staff access code to view staff access history.');
    let query = context.supabase.from('staff_private_access_log')
      .select('id,staff_id,staff_username,staff_role,page,created_at', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id', { ascending: false });
    if (data.since) query = query.gte('created_at', data.since);
    if (data.until) query = query.lt('created_at', data.until);
    if (data.name) query = query.ilike('staff_username', `%${data.name.replace(/[\\%_]/g, '\\$&')}%`);
    if (data.role) query = query.eq('staff_role', data.role);
    if (data.staffId) query = query.eq('staff_id', data.staffId);
    const result = await query.range(data.page * 25, data.page * 25 + 24);
    if (result.error) throw new Error('Staff access history is unavailable.');
    return { owner: true as const, trackingAvailable: false as const, rows: result.data ?? [], total: result.count ?? null };
  });
