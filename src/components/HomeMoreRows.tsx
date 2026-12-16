import { StorageImage } from '@/components/StorageMedia';
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Calendar, ShoppingBag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { HomeNote, HOME_ROW, HOME_ROW_WIDE, RailEnd } from "@/components/HomeSection";
import { ProductCard, type BazaarProductRow } from "@/components/bazaar/BazaarCards";
import { fetchBazaarProducts, searchBazaarProducts } from "@/lib/bazaar";
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { tx } from "@/lib/phase2Text";

/** Upcoming Shows on Home: scheduled shows that have not started, the nearest start first. */
export function HomeUpcomingShows() {
  const term = useSearchTerm();
  const q = useQuery({
    queryKey: ["home-upcoming-shows", term], staleTime: 60_000, refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("scheduled_shows").select("id,seller_username,title,thumbnail_url,category,scheduled_for")
        .gte("scheduled_for", new Date().toISOString()).order("scheduled_for", { ascending: true }).limit(term ? 100 : 10);
      if (error) throw new Error("Upcoming shows are unavailable.");
      return (data ?? []).filter((sh) => searchMatches(term, [sh.title, sh.seller_username], [sh.category])).slice(0, 10);
    },
  });
  if (q.isPending) return <HomeNote icon={Calendar} role="status">{tx("Loading upcoming shows…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("Upcoming shows couldn’t load.")}</HomeNote>;
  if (!q.data.length) return <HomeNote icon={Calendar}>{searchEmptyText(term, tx(HOME_EMPTY_TEXT.upcoming))}</HomeNote>;
  return (
    <div className={HOME_ROW_WIDE} data-testid="home-upcoming-shows">
      {q.data.map((sh) => (
        <Link key={sh.id} to="/live" className="home-card group flex h-full min-w-0 flex-col overflow-hidden">
          <div className="aspect-video overflow-hidden bg-muted">
            {sh.thumbnail_url ? <StorageImage src={sh.thumbnail_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              : <div className="flex h-full items-center justify-center"><Calendar className="h-7 w-7 text-primary/70" aria-hidden="true" /></div>}
          </div>
          <div className="flex flex-1 flex-col gap-1 p-3">
            <p className="line-clamp-2 text-sm font-semibold leading-5">{sh.title}</p>
            {sh.seller_username && <p className="truncate text-xs text-muted-foreground">@{sh.seller_username}</p>}
            <time dateTime={sh.scheduled_for} className="mt-auto text-xs font-bold text-primary">
              {new Date(sh.scheduled_for).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </time>
          </div>
        </Link>
      ))}
      <RailEnd className="w-40" />
    </div>
  );
}

/**
 * PB Trade on Home: items members opened for trade, any kind of merchandise. It is a trading row, not a shop:
 * no price, value or comparison is read or shown, and the database decides what each viewer may see.
 */
export function HomePbTrade({ viewerId }: { viewerId: string | null }) {
  const q = useQuery({
    queryKey: ["home-pb-trade", viewerId ?? "guest"], staleTime: 60_000, refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("vault_cards").select("id,user_id,name,image_url,condition,category")
        .eq("visibility", "public").eq("accept_trades", true).eq("is_demo", false)
        .eq("collection_only", false).neq("status", "sold").eq("is_sold", false)
        .order("created_at", { ascending: false }).limit(10);
      if (error) throw new Error("Trades are unavailable.");
      return data ?? [];
    },
  });
  if (q.isPending) return <HomeNote icon={ArrowLeftRight} role="status">{tx("Loading items open for trade…")}</HomeNote>;
  if (q.isError) return <HomeNote icon={ArrowLeftRight}>{viewerId ? tx("Items open for trade couldn’t load.") : tx("Sign in to see items open for trade.")}</HomeNote>;
  if (!q.data.length) return <HomeNote icon={ArrowLeftRight}>{tx(HOME_EMPTY_TEXT.trade)}</HomeNote>;
  return (
    <div className={HOME_ROW} data-testid="home-pb-trade">
      {q.data.map((c) => {
        const cls = "home-card group flex h-full min-w-0 flex-col overflow-hidden";
        const body = (
          <>
            <div className="aspect-square overflow-hidden bg-muted">
              {c.image_url ? <StorageImage src={c.image_url} alt={c.name} loading="lazy" decoding="async" className="h-full w-full object-contain p-1" />
                : <div className="flex h-full items-center justify-center"><ArrowLeftRight className="h-7 w-7 text-primary/70" aria-hidden="true" /></div>}
            </div>
            <div className="flex flex-1 flex-col gap-1 p-3">
              <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{c.name}</p>
              {c.condition && <p className="text-xs text-muted-foreground">{c.condition}</p>}
              <p className="mt-auto text-xs font-bold text-primary">{c.user_id === viewerId ? tx("Your trade item") : tx("Propose trade")}</p>
            </div>
          </>
        );
        if (c.user_id === viewerId) return <Link key={c.id} to="/trades" className={cls}>{body}</Link>;
        return viewerId
          ? <Link key={c.id} to="/trades" search={{ to: c.user_id, card: c.id } as never} className={cls}>{body}</Link>
          : <Link key={c.id} to="/auth" search={{ returnTo: `/trades?to=${encodeURIComponent(c.user_id)}&card=${encodeURIComponent(c.id)}` }} className={cls}>{body}</Link>;
      })}
      <RailEnd />
    </div>
  );
}

/** PB Bazaar on Home: the newest published retail products, read exactly as the PB Bazaar page reads them. */
export function HomeBazaar() {
  const term = useSearchTerm();
  const q = useQuery({
    queryKey: ["home-bazaar", term], staleTime: 60_000, refetchInterval: 120_000,
    // A search reads matching products (title, brand or department) straight from PB Bazaar, never the newest ones as filler.
    queryFn: async () => (term ? await searchBazaarProducts(term, 12) : (await fetchBazaarProducts(undefined, 0, { sort: "newest" })).items) as unknown as BazaarProductRow[],
  });
  if (q.isPending) return <HomeNote icon={ShoppingBag} role="status">{tx("Loading PB Bazaar products…")}</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">{tx("PB Bazaar products couldn’t load.")}</HomeNote>;
  if (!q.data.length) return <HomeNote icon={ShoppingBag}>{searchEmptyText(term, tx(HOME_EMPTY_TEXT.bazaar))}</HomeNote>;
  return <div className={HOME_ROW} data-testid="home-bazaar">{q.data.slice(0, 10).map((p) => <ProductCard key={p.id} p={p} />)}<RailEnd /></div>;
}
