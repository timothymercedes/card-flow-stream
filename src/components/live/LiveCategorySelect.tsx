import { useEffect, useId, useMemo, useState } from "react";
import { Plus, Search, Star, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import {
  addShowCategory, addTypedCategory, chosenCategories, cleanOwnCategory, existingCategoryNamed, MAX_SHOW_CATEGORIES,
  parentForOwnCategory, popularCategories, removeShowCategory, searchCategories, setPrimaryCategory, showCategory,
  type CategoryChange, type CategoryOption,
} from "@/lib/liveCategories";

/**
 * Searchable category picker for a live show (now or scheduled). The seller searches categories and subcategories
 * or types their own; the first one is the primary category. `value` is the stored list (live_streams.tcg_tags).
 */
export function LiveCategorySelect({ value, onChange, sellerId, compact = false }: {
  value: readonly string[];
  onChange: (tags: string[]) => void;
  sellerId?: string | null;
  compact?: boolean;
}) {
  useTxLanguage();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [recent, setRecent] = useState<CategoryOption[]>([]);
  const chosen = useMemo(() => chosenCategories(value), [value]);
  const chosenValues = useMemo(() => new Set(chosen.map((c) => c.value)), [chosen]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.from("live_streams").select("tcg_tags, seller_id").order("created_at", { ascending: false }).limit(200);
      if (cancelled || !data) return;
      const tally: Record<string, number> = {};
      const mine: CategoryOption[] = [];
      for (const row of data as { tcg_tags: string[] | null; seller_id: string }[]) {
        for (const c of chosenCategories(row.tcg_tags)) {
          tally[c.parent] = (tally[c.parent] ?? 0) + 1;
          if (sellerId && row.seller_id === sellerId && !mine.some((m) => m.value === c.value)) mine.push(c);
        }
      }
      setCounts(tally);
      setRecent(mine.slice(0, 6));
    })();
    return () => { cancelled = true; };
  }, [sellerId]);

  const results = useMemo(() => searchCategories(query), [query]);
  const typed = query.trim();
  const own = typed ? cleanOwnCategory(typed) : null;
  const offerOwn = !!own && own.ok && !existingCategoryNamed(own.name);
  const full = chosen.length >= MAX_SHOW_CATEGORIES;

  const apply = (change: CategoryChange) => {
    if (!change.ok) { setProblem(change.reason); return; }
    setProblem(null);
    setQuery("");
    onChange(change.tags);
  };
  const suggestions = (list: readonly CategoryOption[]) => list.filter((c) => !chosenValues.has(c.value));
  const chip = "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold";
  const optionButton = (c: CategoryOption) => (
    <button key={c.value} type="button" disabled={full} onClick={() => apply(addShowCategory(value, c.value))} className={`${chip} bg-muted text-foreground hover:bg-muted/70 disabled:opacity-50`}>
      <span aria-hidden>{c.emoji}</span>{c.label}
    </button>
  );
  const popular = suggestions(popularCategories(counts, compact ? 6 : 8));
  const recentShown = suggestions(recent);

  return (
    <div className="space-y-3" data-testid="live-category-select">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={tx("Selected categories")}>
          {chosen.map((c, index) => (
            <li key={c.value} className={`${chip} ${index === 0 ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
              <button type="button" onClick={() => onChange(setPrimaryCategory(value, c.value))} disabled={index === 0} className="inline-flex items-center gap-1.5 disabled:cursor-default"
                aria-label={index === 0 ? tx("{{name}} is the primary category", { name: c.label }) : tx("Make {{name}} the primary category", { name: c.label })}>
                <Star className={`h-3.5 w-3.5 ${index === 0 ? "fill-current" : ""}`} aria-hidden />
                <span aria-hidden>{c.emoji}</span>{c.label}
              </button>
              {index === 0 && <span className="rounded-full bg-primary-foreground/20 px-1.5 text-[10px] uppercase tracking-wide">{tx("Primary")}</span>}
              <button type="button" onClick={() => { setProblem(null); onChange(removeShowCategory(value, c.value)); }} aria-label={tx("Remove {{name}}", { name: c.label })} className="-mr-1 rounded-full p-0.5 hover:bg-black/15">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <label htmlFor={inputId} className="sr-only">{tx("Search categories or type your own")}</label>
        <div className="flex items-center gap-2 rounded-xl bg-input px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <input id={inputId} type="search" value={query} maxLength={40} autoComplete="off" disabled={full}
            onChange={(e) => { setQuery(e.target.value); setProblem(null); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (!typed) return;
              const first = results[0];
              apply(first && !chosenValues.has(first.value) && !offerOwn ? addShowCategory(value, first.value) : addTypedCategory(value, typed));
            }}
            placeholder={full ? tx("Remove a category to add another") : tx("Search categories or type your own")}
            className="min-h-11 w-full min-w-0 bg-transparent py-2.5 text-base outline-none placeholder:text-muted-foreground disabled:opacity-60" />
          {query && <button type="button" onClick={() => { setQuery(""); setProblem(null); }} aria-label={tx("Clear search")} className="shrink-0 rounded-full p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">{tx("{{count}} of {{max}} categories. The starred one is your primary category.", { count: chosen.length, max: MAX_SHOW_CATEGORIES })}</p>
        {problem && <p role="alert" className="mt-1 text-xs font-semibold text-destructive">{tx(problem)}</p>}
      </div>

      {typed ? (
        <div className="space-y-2">
          {results.length > 0 && (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border" aria-label={tx("Matching categories")}>
              {results.map((c) => {
                const on = chosenValues.has(c.value);
                return (
                  <li key={c.value}>
                    <button type="button" disabled={on || full} onClick={() => apply(addShowCategory(value, c.value))} className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-60">
                      <span className="min-w-0 truncate"><span aria-hidden className="mr-1.5">{c.emoji}</span><span className="font-semibold">{c.label}</span>{c.parentLabel && <span className="ml-1.5 text-xs text-muted-foreground">{tx("in {{parent}}", { parent: c.parentLabel })}</span>}</span>
                      <span className="shrink-0 text-xs font-bold text-muted-foreground">{on ? tx("Added") : tx("Add")}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {offerOwn && own?.ok && (
            <button type="button" disabled={full} onClick={() => apply(addTypedCategory(value, typed))} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-left text-sm font-semibold hover:bg-muted disabled:opacity-60">
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                {tx("Add your own category “{{name}}”", { name: own.name })}
                <span className="block text-xs font-normal text-muted-foreground">{tx("Listed under {{parent}}", { parent: showCategory(parentForOwnCategory(own.name))?.label ?? "Other" })}</span>
              </span>
            </button>
          )}
          {own && !own.ok && results.length === 0 && <p className="text-xs text-muted-foreground">{tx(own.reason)}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          {recentShown.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Recently used")}</p>
              <div className="flex flex-wrap gap-2">{recentShown.map(optionButton)}</div>
            </div>
          )}
          {popular.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Popular")}</p>
              <div className="flex flex-wrap gap-2">{popular.map(optionButton)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
