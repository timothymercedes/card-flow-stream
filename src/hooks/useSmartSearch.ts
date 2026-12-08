import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { searchMarketplace } from "@/lib/marketplaceSearch";
import { normalizeUserQuery, userSuggestionTarget } from "@/lib/userSearch";
import { addRecent, brandSuggestions, buildVocabulary, categorySuggestions, cleanRecent, correctQuery, recentSearchKey, removeRecent, safePattern, type SearchScope } from "@/lib/smartSearch";

export type ProductHit = { id: string; title: string; image_url: string | null; is_auction?: boolean; current_bid?: number | null; starting_bid?: number | null; price?: number | null; buy_now_price?: number | null; product_details?: unknown; storefront_name?: string | null };
export type PersonHit = { id: string; username: string; avatar_url: string | null; shop_name: string | null; full_name: string | null; is_seller: boolean | null };
export type LiveHit = { id: string; title: string; thumbnail_url: string | null; current_item: string | null };

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(t); }, [value, ms]);
  return v;
}

const RECENT_CHANGED = "pb:recent-searches-changed";

/** Recent searches for one scope, kept on this device; saved only when a search is really run. Every box on the page stays in step. */
export function useRecentSearches(scope: SearchScope) {
  const key = recentSearchKey(scope);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    const read = () => { try { setRecent(cleanRecent(JSON.parse(localStorage.getItem(key) ?? "[]"))); } catch { setRecent([]); } };
    read();
    window.addEventListener(RECENT_CHANGED, read);
    return () => window.removeEventListener(RECENT_CHANGED, read);
  }, [key]);
  const stored = () => { try { return cleanRecent(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return recent; } };
  const write = (next: string[]) => {
    setRecent(next);
    try { if (next.length) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key); window.dispatchEvent(new Event(RECENT_CHANGED)); } catch { /* history is optional */ }
  };
  return {
    recent,
    remember: (term: string) => { if (term.trim()) write(addRecent(stored(), term)); },
    forget: (term: string) => write(removeRecent(stored(), term)),
    clear: () => write([]),
  };
}

/**
 * Live suggestions for a search box. Every read goes through the platform's existing visibility rules
 * (public Marketplace search, privacy-filtered people search, live shows the viewer may see).
 */
export function useSmartSearch(scope: SearchScope, rawTerm: string, active: boolean) {
  const term = useDebounced(rawTerm.trim().slice(0, 200), 200);
  const on = active && term.length >= 2;

  const products = useQuery({ queryKey: ["smart-search-products", term], enabled: on, staleTime: 30_000, placeholderData: keepPreviousData, queryFn: async () => (await searchMarketplace(term, "all", {}, 1, 8)).items as ProductHit[] });
  const noProducts = on && products.isSuccess && !products.isPlaceholderData && products.data.length === 0;
  // The words on current listings, read once and only when a search found nothing.
  const vocabulary = useQuery({ queryKey: ["smart-search-vocabulary"], enabled: noProducts && term.length >= 4, staleTime: 10 * 60_000, queryFn: async () => buildVocabulary((await searchMarketplace("", "all", {}, 1, 60)).items) });
  const correction = noProducts && vocabulary.data ? correctQuery(term, vocabulary.data) : null;
  const corrected = useQuery({ queryKey: ["smart-search-products", correction], enabled: !!correction, staleTime: 30_000, queryFn: async () => (await searchMarketplace(correction ?? "", "all", {}, 1, 8)).items as ProductHit[] });
  const shown = correction && corrected.data?.length ? corrected.data : (products.data ?? []);
  const effective = correction && corrected.data?.length ? correction : term;

  const person = normalizeUserQuery(effective);
  const people = useQuery({ queryKey: ["smart-search-people", person], enabled: on && person.length >= 2, staleTime: 30_000, placeholderData: keepPreviousData, queryFn: async () => {
    const { data } = await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: PersonHit[] | null }>)("search_users", { _query: person, _limit: 6 });
    return (data ?? []).filter((u) => u.username);
  } });
  const pattern = safePattern(effective);
  const live = useQuery({ queryKey: ["smart-search-live", pattern], enabled: on && scope === "global" && pattern.length >= 2, staleTime: 15_000, placeholderData: keepPreviousData, queryFn: async () => {
    const { data } = await supabase.from("live_streams").select("id,title,thumbnail_url,current_item").eq("is_active", true).or(`title.ilike.%${pattern}%,current_item.ilike.%${pattern}%`).limit(4);
    return (data ?? []) as LiveHit[];
  } });

  const allPeople = people.data ?? [];
  return {
    term, on,
    loading: on && (products.isLoading || (!!correction && corrected.isLoading)),
    /** Set when the typed words found nothing and a corrected spelling did. */
    correctedTo: effective !== term ? effective : null,
    products: on ? shown : [],
    categories: on ? categorySuggestions(effective) : [],
    brands: on ? brandSuggestions(shown, effective) : [],
    // Marketplace Search suggests sellers' stores only; Global Search also suggests members.
    people: on ? (scope === "market" ? allPeople.filter((u) => userSuggestionTarget(u).kind === "store") : allPeople) : [],
    live: on && scope === "global" ? (live.data ?? []) : [],
  };
}
