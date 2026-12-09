import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { FormEvent, useState } from "react";
import { SmartSuggestions } from "@/components/SmartSuggestions";
import { useRecentSearches } from "@/hooks/useSmartSearch";
import { tx } from "@/lib/phase2Text";

/** Global Search (top bar): products, members, stores and live shows, with results on the search page. */
export function HeaderSearch({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const history = useRecentSearches("global");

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
          className="h-11 min-w-0 w-full rounded-full border border-border bg-card py-2 pl-9 pr-3 text-base outline-none focus:border-primary sm:text-sm"
          aria-label={tx("Search")}
        />
        <SmartSuggestions scope="global" term={q} open={open} onPick={run} onDone={() => setOpen(false)} />
      </div>
    </form>
  );
}
