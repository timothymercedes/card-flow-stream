import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { SmartSuggestions } from "@/components/SmartSuggestions";
import { useRecentSearches } from "@/hooks/useSmartSearch";
import { tx } from "@/lib/phase2Text";

/** Global Search (top bar): products, members, stores and live shows, with results on the search page. */
export function HeaderSearch({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const history = useRecentSearches("global");
  // On the search results page the bar shows the search being displayed and follows Back and Forward.
  const shown = useRouterState({ select: (st) => (st.location.pathname === "/discover" ? String((st.location.search as { q?: unknown }).q ?? "") : null) });
  useEffect(() => { if (shown !== null) setQ(shown); }, [shown]);

  function run(term: string) {
    const t = term.trim();
    setQ(t); setOpen(false);
    if (t) history.remember(t);
    void navigate({ to: "/discover", search: t ? { q: t } : {} } as never);
  }
  function onSubmit(e: FormEvent) { e.preventDefault(); run(q); }
  return (
    <form onSubmit={onSubmit} className={className} role="search">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          autoComplete="off"
          maxLength={200}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          placeholder={tx("Search cards, products, users, stores…")}
          className="h-11 min-w-0 w-full rounded-full border border-border bg-card py-2 pl-9 pr-11 text-base [&::-webkit-search-cancel-button]:hidden outline-none focus:border-primary sm:text-sm"
          aria-label={tx("Search")}
        />
        {q && <button type="button" aria-label={tx("Clear search")} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); if (shown) run(""); }} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>}
        <SmartSuggestions scope="global" term={q} open={open} onPick={run} onDone={() => setOpen(false)} />
      </div>
    </form>
  );
}
