import { Link } from '@tanstack/react-router';
import { useManagementAttention } from '@/hooks/useManagementAttention';
/** Attention precedes search and all page content; reading a notice never resolves its source task. */
export function ManagementAttention() {
  const { items, total, staff, refresh } = useManagementAttention();
  if (!staff) return null;
  const visible = items.filter(i => i.count == null || i.count > 0);
  return <section aria-label="Needs Your Attention" data-testid="management-attention" className="mx-4 mb-4 mt-4 rounded-xl border border-primary/40 bg-card p-4 lg:mx-8">
    <div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-primary">Needs Your Attention <span className="tabular-nums">{total ?? '—'}</span></h2><button type="button" onClick={() => { void refresh(); }} className="min-h-11 text-sm text-primary">Refresh counts</button></div>
    {total === 0 ? <p className="text-sm text-muted-foreground">You're all caught up. Nothing in these queues needs your action.</p> : <>
      {items.length === 0 && <p role="status" className="text-sm text-muted-foreground">Loading attention counts…</p>}
      <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{visible.map(i => <div key={i.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border p-3"><div className="min-w-0"><p className="text-sm font-medium">{i.label}</p><p className="tabular-nums text-xl font-semibold">{i.count ?? '—'}</p>{i.count == null && <p className="text-xs text-muted-foreground">Count unavailable; open the queue to check.</p>}</div><Link to={(i.tool.tab ? '/admin' : i.tool.to ?? '/admin') as never} search={{ ...i.tool.search, ...(i.tool.tab ? { tab: i.tool.tab } : {}), attention: 'open' } as never} aria-label={`View Now: ${i.label}`} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground">View Now</Link></div>)}</div>
    </>}
  </section>;
}
