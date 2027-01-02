import { Search, X } from "lucide-react";
import { tx } from "@/lib/phase2Text";

type Option<T extends string> = { value: T; label: string; count?: number };

/**
 * One set of list controls for every list page: search, tabs or filter, sort, clear and a result count.
 * Uses the page's own theme tokens, wraps on phones, and tabs scroll sideways instead of clipping.
 */
export function ListControls<Tab extends string, Sort extends string>(p: {
  search: string; onSearch: (v: string) => void; searchPlaceholder: string;
  tabs?: Option<Tab>[]; tab?: Tab; onTab?: (v: Tab) => void;
  sorts?: Option<Sort>[]; sort?: Sort; onSort?: (v: Sort) => void;
  shown: number; total: number; noun: string; canClear: boolean; onClear: () => void; sticky?: boolean;
  /** Phone layout for long pages: 44px controls, and the result count only while a filter is on (the tabs carry the counts). */
  compact?: boolean;
}) {
  return (
    <div className={`${p.sticky ? "sticky top-0 z-20 -mx-4 px-4 backdrop-blur" : ""} ${p.compact ? "mb-2 space-y-1.5 py-1.5 sm:mb-3 sm:space-y-2 sm:py-2" : "mb-3 space-y-2 py-2"} border-b border-border/60 bg-background/85`} data-testid="list-controls">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <label className="relative block min-w-0">
          <span className="sr-only">{tx(p.searchPlaceholder)}</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={p.search} onChange={(e) => p.onSearch(e.target.value)} placeholder={tx(p.searchPlaceholder)}
            className={`${p.compact ? "h-11" : "h-10"} w-full rounded-lg bg-input pl-8 pr-3 text-sm outline-hidden ring-1 ring-border/60 focus:ring-2 focus:ring-ring`} />
        </label>
        {p.sorts && p.onSort && (
          <label className="shrink-0">
            <span className="sr-only">{tx("Sort")}</span>
            <select value={p.sort} onChange={(e) => p.onSort?.(e.target.value as Sort)} className={`${p.compact ? "h-11" : "h-10"} max-w-[8.5rem] rounded-lg sm:max-w-[11rem] bg-input px-2 text-xs font-semibold outline-hidden ring-1 ring-border/60 focus:ring-2 focus:ring-ring`}>
              {p.sorts.map((s) => <option key={s.value} value={s.value}>{tx(s.label)}</option>)}
            </select>
          </label>
        )}
      </div>
      {p.tabs && p.onTab && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist">
          {p.tabs.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={p.tab === t.value} onClick={() => p.onTab?.(t.value)}
              className={`${p.compact ? "min-h-11 " : ""}shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${p.tab === t.value ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card"}`}>
              {tx(t.label)}{t.count != null && <span className="ml-1 opacity-70">{t.count}</span>}
            </button>
          ))}
        </div>
      )}
      <div data-testid="list-count" className={`${p.compact && !p.canClear ? "hidden sm:flex" : "flex"} ${p.compact ? "min-h-11 sm:min-h-6" : "min-h-6"} items-center justify-between gap-2 text-xs text-muted-foreground`}>
        <span aria-live="polite">{p.shown === p.total ? `${p.total} ${p.noun}` : `${p.shown} of ${p.total} ${p.noun}`}</span>
        {p.canClear && <button type="button" onClick={p.onClear} className={`${p.compact ? "min-h-11 " : ""}inline-flex items-center gap-1 font-semibold text-primary`}><X className="h-3.5 w-3.5" />{tx("Clear filters")}</button>}
      </div>
    </div>
  );
}
