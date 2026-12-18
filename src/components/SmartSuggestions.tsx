import { StorageImage } from '@/components/StorageMedia';
import { WithActivity } from "@/components/ActivityDot";
import { Link } from "@tanstack/react-router";
import { Clock, LayoutGrid, Radio, Search, Store, Tag, X } from "lucide-react";
import { userSuggestionTarget } from "@/lib/userSearch";
import { suggestionPrice, type SearchScope } from "@/lib/smartSearch";
import { useRecentSearches, useSmartSearch } from "@/hooks/useSmartSearch";
import { tx } from "@/lib/phase2Text";

const ROW = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted outline-hidden";
const HEAD = "px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground";
const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // keeps the box focused so a tap is not lost to blur

/**
 * The suggestion panel under a search box. `scope` decides what is suggested and where "see all" goes:
 * Global Search covers products, members, stores and live shows; Marketplace Search covers listings,
 * categories, brands and sellers. `onPick` runs a search with the given words; `onDone` closes the panel.
 */
export function SmartSuggestions({ scope, term, open, onPick, onDone }: { scope: SearchScope; term: string; open: boolean; onPick: (term: string) => void; onDone: () => void }) {
  const s = useSmartSearch(scope, term, open);
  const history = useRecentSearches(scope);
  if (!open) return null;
  const typed = term.trim();
  const go = (t: string) => { history.remember(t); onPick(t); onDone(); };
  const leave = (t?: string) => { if (t) history.remember(t); onDone(); };
  const panel = "absolute left-0 right-0 z-50 mt-1 max-h-[70dvh] overflow-y-auto rounded-xl border border-border bg-popover text-left text-popover-foreground shadow-lg";

  if (typed.length < 2) {
    if (history.recent.length === 0) return null;
    return (
      <div className={panel} data-testid="search-suggestions" aria-label={tx("Recent searches")}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
          <p className={HEAD}>{tx("Recent searches")}</p>
          <button type="button" onMouseDown={keep} onClick={history.clear} className="px-3 pt-2 text-xs font-semibold text-primary hover:underline">{tx("Clear All")}</button>
        </div>
        <ul>
          {history.recent.map((r) => (
            <li key={r} className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
              <button type="button" onMouseDown={keep} onClick={() => go(r)} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"><Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><span className="truncate">{r}</span></button>
              <button type="button" onMouseDown={keep} onClick={() => history.forget(r)} aria-label={tx("Remove {{label}} from recent searches", { label: r })} className="mr-1 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const empty = !s.loading && s.products.length === 0 && s.categories.length === 0 && s.people.length === 0 && s.live.length === 0;
  const products = s.products.length > 0 && (
    <section aria-label={tx("Products")}>
      <p className={HEAD}>{scope === "market" ? tx("Listings") : tx("Products")}</p>
      {s.products.slice(0, 5).map((p) => {
        const price = suggestionPrice(p);
        return (
          <Link key={p.id} to="/market/$id" params={{ id: p.id }} onMouseDown={keep} onClick={() => leave(typed)} className={ROW}>
            {p.image_url ? <StorageImage src={p.image_url} alt="" loading="lazy" className="h-10 w-10 rounded object-cover" /> : <span className="h-10 w-10 rounded bg-muted" />}
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{p.title}</span>{p.storefront_name && <span className="block truncate text-xs text-muted-foreground">{p.storefront_name}</span>}</span>
            <span className="text-sm font-bold text-primary">{price == null ? "—" : `$${price.toFixed(2)}`}{p.is_auction && price != null && <span className="ml-1 text-[10px] font-semibold text-muted-foreground">bid</span>}</span>
          </Link>
        );
      })}
    </section>
  );
  const categories = s.categories.length > 0 && (
    <section aria-label={tx("Categories")}>
      <p className={HEAD}>{tx("Categories")}</p>
      {s.categories.map((c) => (
        <Link key={c.value} to="/market" search={{ department: c.value }} onMouseDown={keep} onClick={() => leave()} className={ROW}>
          <LayoutGrid className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><span className="truncate text-sm">{c.label}</span><span className="text-[10px] font-bold text-muted-foreground">{tx("Category")}</span>
        </Link>
      ))}
    </section>
  );
  const brands = s.brands.length > 0 && (
    <section aria-label={tx("Brands")}>
      <p className={HEAD}>{tx("Brands")}</p>
      {s.brands.map((b) => (
        <Link key={b} to="/market" search={{ filters: { brand: b } }} onMouseDown={keep} onClick={() => leave()} className={ROW}>
          <Tag className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><span className="truncate text-sm">{b}</span><span className="text-[10px] font-bold text-muted-foreground">{tx("Brand")}</span>
        </Link>
      ))}
    </section>
  );
  const people = s.people.length > 0 && (
    <section aria-label={scope === "market" ? tx("Sellers") : tx("Stores and members")}>
      <p className={HEAD}>{scope === "market" ? tx("Sellers") : tx("Stores and members")}</p>
      {s.people.slice(0, 4).map((u) => {
        const target = userSuggestionTarget(u);
        const body = (<>
          <WithActivity userId={u.id}><span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-muted text-center text-xs font-bold leading-8">{u.avatar_url ? <StorageImage src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : u.username[0]?.toUpperCase()}</span></WithActivity>
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{target.kind === "store" ? u.shop_name : (u.full_name || `@${u.username}`)}</span><span className="block truncate text-xs text-muted-foreground">@{u.username}</span></span>
          {target.kind === "store" ? <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-primary"><Store className="h-3 w-3" />{tx("Store")}</span> : <span />}
        </>);
        return target.kind === "store"
          ? <Link key={u.id} to="/seller/$username" params={{ username: u.username }} onMouseDown={keep} onClick={() => leave()} className={ROW}>{body}</Link>
          : <Link key={u.id} to="/@{$username}" params={{ username: u.username }} onMouseDown={keep} onClick={() => leave()} className={ROW}>{body}</Link>;
      })}
    </section>
  );
  const live = s.live.length > 0 && (
    <section aria-label={tx("Live shows")}>
      <p className={HEAD}>{tx("Live now")}</p>
      {s.live.map((l) => (
        <Link key={l.id} to="/live/$id" params={{ id: l.id }} onMouseDown={keep} onClick={() => leave()} className={ROW}>
          {l.thumbnail_url ? <StorageImage src={l.thumbnail_url} alt="" loading="lazy" className="h-10 w-10 rounded object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded bg-muted"><Radio className="h-4 w-4 text-live" aria-hidden="true" /></span>}
          <span className="min-w-0"><span className="block truncate text-sm font-medium">{l.title}</span>{l.current_item && <span className="block truncate text-xs text-muted-foreground">{l.current_item}</span>}</span>
          <span className="text-[10px] font-bold text-live">{tx("LIVE")}</span>
        </Link>
      ))}
    </section>
  );

  return (
    <div className={panel} data-testid="search-suggestions" aria-label={tx("Search suggestions")}>
      {s.correctedTo && (
        <p className="border-b border-border px-3 py-2 text-xs text-muted-foreground" data-testid="search-correction">
          Showing results for <button type="button" onMouseDown={keep} onClick={() => go(s.correctedTo ?? typed)} className="font-bold text-primary hover:underline">{s.correctedTo}</button>. Nothing matched “{typed}”.
        </p>
      )}
      {scope === "market" ? <>{products}{categories}{brands}{people}</> : <>{products}{people}{live}{categories}{brands}</>}
      {s.loading && s.products.length === 0 && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">{tx("Searching…")}</p>}
      {empty && <p className="px-3 py-2 text-sm text-muted-foreground">{tx("No suggestions for “{{typed}}”.", { typed })}</p>}
      <button type="button" onMouseDown={keep} onClick={() => go(s.correctedTo ?? typed)} className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-t border-border px-3 py-2 text-left text-sm font-semibold text-primary hover:bg-muted">
        <Search className="h-4 w-4" aria-hidden="true" /><span className="truncate">{scope === "market" ? tx("Search the Marketplace for") : tx("See all results for")} “{s.correctedTo ?? typed}”</span>
      </button>
    </div>
  );
}
