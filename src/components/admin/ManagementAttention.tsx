import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { useManagementAttention } from '@/hooks/useManagementAttention';
import { attentionOrder } from '@/lib/managementAttention';

const FIRST = 4;
/**
 * Attention precedes Quick Access, search and all page content; reading a notice never resolves its source task.
 * One compact row per queue, the largest first, each opening its own filtered records.
 */
export function ManagementAttention() {
  const { items, total, staff, refresh } = useManagementAttention();
  const [all, setAll] = useState(false);
  if (!staff) return null;
  const waiting = attentionOrder(items), visible = all ? waiting : waiting.slice(0, FIRST);
  return <section aria-label="Needs Your Attention" data-testid="management-attention" className="mx-4 mb-2 mt-3 rounded-xl border border-primary/40 bg-card px-3 py-2 lg:mx-8">
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-primary"><span className="truncate">Needs Your Attention</span><span className="rounded-full bg-primary px-2 py-0.5 text-xs tabular-nums text-primary-foreground" data-testid="attention-total">{total ?? '—'}</span></h2>
      <button type="button" onClick={() => { void refresh(); }} aria-label="Refresh counts" title="Refresh counts" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-foreground/5"><RefreshCw className="h-4 w-4" aria-hidden="true" /></button>
    </div>
    {total === 0 ? <p className="pb-1 text-sm text-muted-foreground">You're all caught up. Nothing in these queues needs your action.</p> : <>
      {items.length === 0 && <p role="status" className="pb-1 text-sm text-muted-foreground">Loading attention counts…</p>}
      <ul className="grid gap-1.5 pb-1 sm:grid-cols-2 xl:grid-cols-4">{visible.map(i => <li key={i.key} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border py-1 pl-2 pr-1" data-testid="attention-item">
        <span className={`min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${i.count == null ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary'}`} title={i.count == null ? 'Count unavailable; open the queue to check.' : undefined}>{i.count ?? '—'}</span>
        <span className="truncate text-sm font-medium">{i.label}</span>
        <Link to={(i.tool.tab ? '/admin' : i.tool.to ?? '/admin') as never} search={{ ...i.tool.search, ...(i.tool.tab ? { tab: i.tool.tab } : {}), attention: 'open' } as never} aria-label={`View Now: ${i.label}`} className="inline-flex min-h-10 items-center rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground">View Now</Link>
      </li>)}</ul>
      {waiting.length > FIRST && <button type="button" onClick={() => setAll(a => !a)} aria-expanded={all} className="min-h-9 text-xs font-semibold text-primary">{all ? 'Show fewer' : `Show all ${waiting.length} queues`}</button>}
    </>}
  </section>;
}
