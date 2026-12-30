import { useId } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useAuth } from './useAuth';
import { supabase } from '@/integrations/supabase/client';
import { memberRoles } from '@/lib/memberRoles';
import { MGMT_DEPARTMENTS, toolVisible } from '@/lib/managementCenter';
import { attentionTotal, type AttentionItem } from '@/lib/managementAttention';
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from '@/lib/staffPortalRequest';
import { getSecurityAlertsFn } from '@/lib/trustSafety.functions';
import { getBazaarExceptionCount } from '@/lib/bazaarFulfillment.functions';
import { getStaffCodeStatus } from '@/lib/staffCode.functions';
import { useRealtimeChannel } from '@/lib/realtime';
import { ORDER_REQUEST_OPEN_STATUS, sourceMissing } from '@/lib/orderRequests';

/** Caller-scoped counts shared by all portal placements; failure is unknown, never a cleared queue. */
export function useManagementAttention() {
  const { user } = useAuth();
  const client = useQueryClient(), instance = useId();
  const security = useServerFn(getSecurityAlertsFn), bazaarCount = useServerFn(getBazaarExceptionCount);
  const readAccess = useServerFn(getStaffCodeStatus);
  const roles = useQuery({ queryKey: ['my-staff-roles', user?.id], enabled: !!user, staleTime: 60_000, queryFn: () => memberRoles(user!.id) });
  const staff = (roles.data ?? []).some(r => ['owner','admin','moderator','support'].includes(r));
  const access = useQuery({queryKey:['staff-code-status',user?.id],enabled:!!user && staff,queryFn:readAccess,staleTime:15_000,retry:false});
  const unlocked = !!(access.data?.installed && access.data.unlocked);
  const key = ['management-attention', user?.id, [...(roles.data ?? [])].sort().join(','),unlocked];
  const query = useQuery({ queryKey: key, enabled: !!user && staff, staleTime: 15_000, refetchInterval: 30_000, refetchIntervalInBackground: false, retry: false,
    queryFn: async () => {
      const tools = new Map(MGMT_DEPARTMENTS.flatMap(d => d.tools.map(t => [t.key,t] as const)));
      const tasks: { key: string; label: string; /** The tool whose records the count opens, when it is not the key itself. */ toolKey?: string; search?: Record<string, string>; /** Left out, not shown as unknown, while its table is not installed. */ optional?: boolean;
        read: () => PromiseLike<{ count: number | null; error: unknown; status?: number }> }[] = [
        { key: 'reports', label: 'Earlier reports', read: () => supabase.from('user_reports').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq('status','open') },
        { key: 'mod_reports', label: 'Report cases', read: () => supabase.from('moderation_reports').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in('status',['open','investigating','escalated']) },
        { key: 'support', label: 'Support tickets', read: () => supabase.from('support_tickets').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in('status',['open','pending']) },
        { key: 'mod_disputes', label: 'Disputes', read: () => supabase.from('disputes').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).is('closed_at',null).is('resolved_at',null) },
        { key: 'verifications', label: 'Pending verifications', read: () => supabase.from('profiles').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in('verification_status',['pending','reverify_required']) },
        // Only a buyer's or seller's unresolved request for staff help; ordinary order activity is never a staff alert.
        { key: 'orders', label: 'Order help requests', search: { filter: 'requests' }, read: () => supabase.from('order_cancellations').select('id', { head: true, count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq('admin_requested', true).eq('status', ORDER_REQUEST_OPEN_STATUS) },
        // Genuine exceptions only: past the order's own ship-by time, or cancelled after payment without a refund.
        { key: 'order-exceptions', label: 'Overdue shipments and refunds due', toolKey: 'orders', search: { filter: 'exceptions' }, optional: true,
          read: () => (supabase as any).from('order_staff_exceptions').select('id', { count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).is('resolved_at', null).limit(1) }, // not a HEAD read: only a read with a body says the table is missing
        { key: 'order-returns', label: 'Escalated return reviews', toolKey: 'orders', search: { filter: 'returns' }, optional: true,
          read: () => (supabase as any).from('order_returns').select('id', { count: 'exact' }).setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).eq('staff_requested', true).in('status', ['requested','approved','label_ready','in_transit','delivered','refund_pending']).limit(1) },
        { key: 'bazaar-fulfillment', label: 'PB Bazaar supplier exceptions', read: () => bazaarCount() },
      ];
      const items = (await Promise.all(tasks.flatMap(task => {
        const tool = tools.get(task.toolKey ?? task.key);
        if (!tool || !toolVisible(tool, roles.data ?? [])) return [];
        return [(async (): Promise<AttentionItem | null> => {
          let count: number | null = null;
          try {
            const r = await task.read();
            if (r.error) { if (task.optional && sourceMissing(r as { status?: number; error?: { code?: string } })) return null; }
            else count = r.count;
          } catch { /* unreadable */ }
          return { key: task.key, label: task.label, count, tool: task.search ? { ...tool, search: task.search } : tool };
        })()];
      }))).filter((i): i is AttentionItem => i !== null);
      const tool = tools.get('fraud_security');
      if (tool && toolVisible(tool, roles.data ?? [])) {
        let count: number | null = null;
        try { if (unlocked) { const r = await security(); count = r.bounded ? null : r.investigations.filter(i => i.open > 0).length; } } catch { /* staff code remains mandatory */ }
        items.push({ key: tool.key, label: 'Security investigations', count, tool });
      }
      return items;
    },
  });
  // Only published sources are subscribed. Other queues retain visible/focus refresh until a reviewed doorbell exists.
  useRealtimeChannel({ name: `management-attention-${user?.id}-${instance}`, enabled: !!user && staff }, ch => ch
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user?.id}` }, () => { void client.invalidateQueries({ queryKey: ['management-attention', user?.id] }); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, () => { void client.invalidateQueries({ queryKey: ['management-attention', user?.id] }); }));
  const items = query.data ?? [];
  return { items, total: query.isPending || query.isError ? null : attentionTotal(items), staff, roles: roles.data ?? [], refresh: () => query.refetch() };
}
