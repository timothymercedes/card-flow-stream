import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { arrangeRecords, recordDateKey, type RecordSort } from '@/lib/managementLists';
import { tx, useTxLanguage } from '@/lib/phase2Text';

const TONE = { neutral: 'bg-muted text-muted-foreground', urgent: 'bg-destructive/15 text-destructive', attention: 'bg-primary text-primary-foreground', ok: 'bg-primary/15 text-primary' } as const;
export type SectionTone = keyof typeof TONE;

/**
 * One management section as a compact card: its name, a real count and a status, with the records behind it shown only
 * once the card is opened. A count that could not be read shows a dash, never a zero. The open state is remembered for
 * the browser tab, so coming back from a record does not close the section again.
 */
export function MgmtSection({ id, title, about, count, status, tone = 'neutral', defaultOpen = false, children }: {
  id: string; title: ReactNode; about?: ReactNode; count?: number | null; status?: ReactNode; tone?: SectionTone; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [mounted, setMounted] = useState(defaultOpen);
  const panel = useId();
  useEffect(() => {
    try { const saved = sessionStorage.getItem(`pbl_mgmt_section_${id}`); if (saved === '1' || saved === '0') { setOpen(saved === '1'); if (saved === '1') setMounted(true); } } catch { /* private browsing */ }
  }, [id]);
  const toggle = () => setOpen((o) => { try { sessionStorage.setItem(`pbl_mgmt_section_${id}`, o ? '0' : '1'); } catch { /* private browsing */ } if (!o) setMounted(true); return !o; });
  const badge = count === undefined ? null : count === null ? TONE.neutral : count > 0 ? TONE[tone === 'neutral' ? 'attention' : tone] : TONE.neutral;
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card" data-testid={`mgmt-section-${id}`} data-open={open ? 'true' : 'false'}>
      <button type="button" onClick={toggle} aria-expanded={open} aria-controls={panel}
        className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-foreground/5 sm:px-4">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{title}</span>
          {about && <span className="block truncate text-xs text-muted-foreground">{about}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {status && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{status}</span>}
          {badge && <span className={`min-w-6 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${badge}`} aria-label={count === null ? 'Count unavailable' : `${count} records`}>{count ?? '—'}</span>}
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {mounted && <div id={panel} hidden={!open} className="min-w-0 border-t border-border p-3 sm:p-4">{children}</div>}
    </section>
  );
}

const SIZES = [10, 25, 50] as const;
const control = 'h-10 rounded-lg border border-border bg-background px-2 text-sm outline-hidden focus-visible:border-primary';

/**
 * A long list shown one page at a time, with one search box, date ordering where the records carry a date, and page
 * controls. Short lists render untouched. Nothing is removed from the list: every record stays reachable by page or search,
 * and the footer states how many match. `as` names the element the controls must be to sit legally inside a list or table.
 */
export function PagedRecords<T>({ rows, children, size = 10, as = 'div', label = 'records', reveal }: {
  rows: readonly T[]; children: (page: T[]) => ReactNode; size?: number; as?: 'div' | 'li' | 'tr'; label?: string;
  /** The record a direct link points at: its page opens first, so the link never lands on a page without it. */
  reveal?: (row: T) => boolean;
}) {
  useTxLanguage();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<RecordSort>('listed');
  const [chosen, setPage] = useState<number | null>(null);
  const [per, setPer] = useState(size);
  useEffect(() => { setPage(null); }, [query, sort, per, rows.length]);
  if (rows.length <= size) return <>{children([...rows])}</>;
  const linked = reveal && !query && sort === 'listed' ? rows.findIndex(reveal) : -1;
  const view = arrangeRecords(rows, { query, sort, page: chosen ?? (linked >= 0 ? Math.floor(linked / per) + 1 : 1), size: per });
  const dated = recordDateKey(rows) !== null;
  const wrap = (key: string, node: ReactNode) => as === 'tr' ? <tr key={key}><td colSpan={99} className="p-0">{node}</td></tr>
    : as === 'li' ? <li key={key} className="col-span-full list-none">{node}</li> : <div key={key} className="col-span-full">{node}</div>;
  return (
    <>
      {wrap('controls', (
        <div className="flex flex-wrap items-center gap-2 py-1" data-testid="paged-controls">
          <label className="relative min-w-0 flex-1 basis-44">
            <span className="sr-only">{tx('Search this list')}</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Search this list ({{count}})', { count: rows.length.toLocaleString() })} className={`${control} w-full pl-8`} />
          </label>
          {dated && <label><span className="sr-only">{tx('Order')}</span><select value={sort} onChange={(e) => setSort(e.target.value as RecordSort)} className={control}><option value="listed">{tx('Priority order')}</option><option value="newest">{tx('Newest first')}</option><option value="oldest">{tx('Oldest first')}</option></select></label>}
        </div>
      ))}
      {view.total === 0 ? wrap('none', <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">{tx('Nothing in this list matches “{{query}}”.', { query })}</p>) : children(view.rows)}
      {wrap('pager', (
        <nav aria-label={`Pages of ${label}`} className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs text-muted-foreground" data-testid="paged-pager">
          <span className="tabular-nums" role="status">{tx('{{from}}–{{to}} of {{total}}', { from: view.from.toLocaleString(), to: view.to.toLocaleString(), total: view.total.toLocaleString() })}</span>
          <span className="flex items-center gap-1">
            <label><span className="sr-only">{tx('Per page')}</span><select value={per} onChange={(e) => setPer(Number(e.target.value))} className={`${control} text-xs`}>{[...new Set([size, ...SIZES])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{tx('{{count}} per page', { count: n })}</option>)}</select></label>
            <button type="button" disabled={view.current <= 1} onClick={() => setPage(view.current - 1)} aria-label={tx('Previous page')} className="flex h-10 w-10 items-center justify-center rounded-lg border border-border text-foreground disabled:opacity-40"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
            <span className="px-1 tabular-nums">{view.current} / {view.pages}</span>
            <button type="button" disabled={view.current >= view.pages} onClick={() => setPage(view.current + 1)} aria-label={tx('Next page')} className="flex h-10 w-10 items-center justify-center rounded-lg border border-border text-foreground disabled:opacity-40"><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
          </span>
        </nav>
      ))}
    </>
  );
}
