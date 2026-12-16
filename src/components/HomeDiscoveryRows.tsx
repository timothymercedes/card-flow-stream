import { StorageImage } from '@/components/StorageMedia';
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Flame, ShoppingBag } from "lucide-react";
import { HomeNote, HOME_ROW, RailEnd } from "@/components/HomeSection";
import { HOME_EMPTY_TEXT } from "@/lib/homeLayout";
import { getRecentlySold, getTrendingProducts, type PublicTrendingProduct, type RecentlySoldItem } from "@/lib/discovery.functions";
import { TREND_SOURCE_LABEL, type TrendSource } from "@/lib/trending";
import { tx } from "@/lib/phase2Text";

const GRID = HOME_ROW;
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const CHANNELS: { key: "all" | TrendSource; label: string }[] = [{ key: "all", label: "All" }, { key: "marketplace", label: "Marketplace" }, { key: "live", label: "Live" }, { key: "bazaar", label: "PB Bazaar" }, { key: "vault", label: "Vault" }];

function Picture({ src, alt }: { src: string | null; alt: string }) {
  return <div className="aspect-square overflow-hidden bg-muted">{src ? <StorageImage src={src} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : null}</div>;
}

/** Trending across every division, from genuine engagement only. */
export function HomeTrending({ limit = 5, onEmpty, onShown }: { limit?: number; onEmpty?: (empty: boolean) => void; onShown?: (ids: string[]) => void }) {
  const load = useServerFn(getTrendingProducts);
  const [data, setData] = useState<{ ok: boolean; items: PublicTrendingProduct[] } | null>(null);
  useEffect(() => { let live = true; load().then((r) => { if (live) setData(r); }, () => { if (live) setData({ ok: false, items: [] }); }); return () => { live = false; }; }, [load]);
  const shownIds = (data?.items ?? []).slice(0, limit).flatMap((p) => (p.href.to === "/market/$id" && p.href.params["id"] ? [p.href.params["id"]] : [])).join(",");
  useEffect(() => { if (data) { onEmpty?.(data.ok && data.items.length === 0); onShown?.(shownIds ? shownIds.split(",") : []); } }, [data, shownIds, onEmpty, onShown]);
  if (!data) return <HomeNote icon={Flame}>Loading trending products…</HomeNote>;
  if (!data.ok) return <HomeNote role="alert" tone="error">Trending products couldn’t load.</HomeNote>;
  if (!data.items.length) return <HomeNote icon={Flame}>Nothing is trending yet. Products appear here when members bid, make offers, save or buy them.</HomeNote>;
  return (
    <div className={GRID} data-testid="home-trending">
      {data.items.slice(0, limit).map((p) => (
        <Link key={p.id} to={p.href.to} params={p.href.params as never} className="home-card group flex h-full min-w-0 flex-col overflow-hidden">
          <Picture src={p.imageUrl} alt={p.title} />
          <div className="flex flex-1 flex-col gap-1 p-3">
            <span className="w-fit rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{TREND_SOURCE_LABEL[p.source]}</span>
            <p className="line-clamp-2 text-sm font-semibold">{p.title}</p>
            {p.priceCents != null && <p className="mt-auto text-sm font-bold text-primary">{money(p.priceCents)}</p>}
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Recently Sold across every division: paid, verified sales, shown at the price actually paid. Display only. */
export function HomeRecentlySold({ limit = 10, onEmpty, sample, grid = false }: { limit?: number; /** The dedicated Recently Sold page: a full grid instead of a row. */ grid?: boolean; onEmpty?: (empty: boolean) => void; /** Development-only sample content for layout review. */ sample?: RecentlySoldItem[] | undefined }) {
  const load = useServerFn(getRecentlySold);
  const { preferences } = useDiscoveryPreferences();
  const [channel, setChannel] = useState<"all" | TrendSource>("all");
  const [category, setCategory] = useState("all");
  const [data, setData] = useState<{ available: boolean; items: RecentlySoldItem[] } | null>(null);
  useEffect(() => {
    let live = true; setData(null);
    if (sample) { setData({ available: true, items: sample.filter((i) => i.channel !== "pb_store" && (channel === "all" || i.channel === channel)) }); return; }
    load({ data: { limit: grid ? 48 : 24, ...(channel === "all" ? {} : { channel }) } }).then((r) => { if (live) setData(r); }, () => { if (live) setData({ available: false, items: [] }); });
    return () => { live = false; };
  }, [load, channel, sample]);
  // Only a finished read of every channel with nothing to show counts as empty; a filter that matches nothing keeps the section open.
  const nothingSold = !!data && channel === "all" && (!data.available || data.items.length === 0);
  useEffect(() => { if (data && channel === "all") onEmpty?.(nothingSold); }, [data, channel, nothingSold, onEmpty]);
  if (data && !data.available) return <HomeNote icon={ShoppingBag}>Recently Sold is temporarily unavailable. Verified sales will appear here once it is switched on.</HomeNote>;
  const categories = [...new Set((data?.items ?? []).map((i) => i.category).filter((c): c is string => !!c))].slice(0, 10);
  const shown = (data?.items ?? []).filter((i) => (category === "all" || i.category === category) && discoveryAllowed(preferences, i.title, [i.category])).slice(0, limit);
  return (
    <div data-testid="home-recently-sold">
      <div className="mb-3 flex flex-col gap-2">
        <div role="group" aria-label="Sales channel" className="no-scrollbar flex gap-2 overflow-x-auto">
          {CHANNELS.map((c) => <button key={c.key} type="button" aria-pressed={channel === c.key} onClick={() => { setChannel(c.key); setCategory("all"); }} className={`pb-chip shrink-0 ${channel === c.key ? "bg-primary text-primary-foreground" : ""}`}>{c.label}</button>)}
        </div>
        {categories.length > 1 && (
          <div role="group" aria-label="Product category" className="no-scrollbar flex gap-2 overflow-x-auto">
            <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")} className={`pb-chip shrink-0 ${category === "all" ? "bg-primary text-primary-foreground" : ""}`}>All categories</button>
            {categories.map((c) => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`pb-chip shrink-0 ${category === c ? "bg-primary text-primary-foreground" : ""}`}>{c}</button>)}
          </div>
        )}
      </div>
      {!data ? <HomeNote icon={ShoppingBag}>Loading recent sales…</HomeNote>
        : shown.length === 0 ? <HomeNote icon={ShoppingBag}>{searchEmptyText(preferences.search, tx(HOME_EMPTY_TEXT.sold))}</HomeNote>
        : (
          <div className={grid ? "pb-product-grid" : HOME_ROW} data-testid="recently-sold-items">
            {shown.map((s) => (
              <article key={s.ref} className="home-card flex h-full min-w-0 flex-col overflow-hidden">
                <Picture src={s.imageUrl} alt={s.title} />
                <div className="flex flex-1 flex-col gap-1 p-3">
                  <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold">{TREND_SOURCE_LABEL[s.channel as TrendSource] ?? s.channel}</span>
                  <p className="line-clamp-2 text-sm font-semibold">{s.title}</p>
                  {s.condition && <p className="text-xs text-muted-foreground">{s.condition}</p>}
                  <p className="mt-auto text-sm font-bold">Sold for {money(s.priceCents)}</p>
                  <p className="text-[11px] text-muted-foreground">{new Date(s.soldAt).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</p>
                </div>
              </article>
            ))}
            <RailEnd />
          </div>
        )}
    </div>
  );
}
