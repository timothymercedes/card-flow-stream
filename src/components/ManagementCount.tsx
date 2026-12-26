import { useManagementAttention } from '@/hooks/useManagementAttention';
export function ManagementCount() {
  const { total, staff } = useManagementAttention();
  if (!staff || total === 0) return null;
  return <span data-testid="portal-attention-count" aria-label={total == null ? 'Attention count unavailable' : `${total} unresolved tasks`} className="ml-auto shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs font-bold tabular-nums text-primary-foreground">{total ?? '—'}</span>;
}
