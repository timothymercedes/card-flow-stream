import { useManagementAttention } from '@/hooks/useManagementAttention';
import { CountBadge } from '@/components/CountBadge';
import { attentionBadge } from '@/lib/managementAttention';
/** The staff portal's unresolved tasks, in the same badge every menu uses: "at least" when a queue cannot be read, a dash when none can. */
export function ManagementCount() {
  const { items, total, staff } = useManagementAttention();
  if (!staff) return null;
  const badge = items.length ? attentionBadge(items) : { count: total, atLeast: false };
  return <CountBadge {...badge} testId="portal-attention-count" label={badge.count == null ? 'Attention count unavailable' : `${badge.count}${badge.atLeast ? ' or more' : ''} unresolved tasks`} className="ml-auto" />;
}
