import { Link, useNavigate } from "@tanstack/react-router";
import { Search, Store } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { normalizeUserQuery, userSuggestionTarget } from "@/lib/userSearch";

type Suggestion = { id: string; username: string; avatar_url: string | null; shop_name: string | null; full_name: string | null; is_seller: boolean | null };

export function HeaderSearch({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Suggestion[]>([]);
  const reqId = useRef(0);

  useEffect(() => {
    const term = normalizeUserQuery(q);
    if (term.length < 2 || !open) { setPeople([]); return; }
    const id = ++reqId.current;
    const t = window.setTimeout(async () => {
      const { data } = await (supabase.rpc as any)("search_users", { _query: term, _limit: 6 });
      if (id === reqId.current) setPeople(((data as Suggestion[]) || []).filter((u) => u.username));
    }, 200);
    return () => window.clearTimeout(t);
  }, [q, open]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const term = q.trim();
    setOpen(false);
    navigate({ to: "/discover", search: term ? { q: term } : {} } as any);
  }
  const term = q.trim();
  return (
    <form onSubmit={onSubmit} className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          placeholder="Search cards, products, users, stores…"
          className="h-11 min-w-0 w-full rounded-full border border-border bg-card py-2 pl-9 pr-3 text-base outline-none focus:border-primary sm:text-sm"
          aria-label="Search"
        />
        {open && normalizeUserQuery(q).length >= 2 && (
          <div role="listbox" aria-label="Search suggestions" className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
            {people.map((u) => {
              const target = userSuggestionTarget(u);
              const cls = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 hover:bg-muted";
              const body = (<>
                <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-muted text-center text-xs font-bold leading-8">
                  {u.avatar_url ? <img src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : u.username[0]?.toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{target.kind === "store" ? u.shop_name : (u.full_name || `@${u.username}`)}</span>
                  <span className="block truncate text-xs text-muted-foreground">@{u.username}</span>
                </span>
                {target.kind === "store" ? <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-primary"><Store className="h-3 w-3" />Store</span> : <span />}
              </>);
              return target.kind === "store"
                ? <Link key={u.id} role="option" aria-selected={false} to="/seller/$username" params={{ username: u.username }} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)} className={cls}>{body}</Link>
                : <Link key={u.id} role="option" aria-selected={false} to="/@{$username}" params={{ username: u.username }} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)} className={cls}>{body}</Link>;
            })}
            <Link to="/discover" search={{ q: term } as any} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)} className="block border-t border-border px-3 py-2 text-sm font-semibold text-primary hover:bg-muted">
              See all results for “{term}”
            </Link>
          </div>
        )}
      </div>
    </form>
  );
}
