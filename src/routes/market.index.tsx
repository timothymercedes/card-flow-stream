import { tx } from "@/lib/phase2Text";
import { HomeHero } from "@/components/HomeHero";
import { HeroStats } from "@/components/HeroStats";
import { ExplorePullBid } from "@/components/ExplorePullBid";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "@tanstack/react-router";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Search, Flame, Clock, Tag, ChevronDown, Check, X, SlidersHorizontal, Heart, Plus, Radio } from "lucide-react";
import { LISTING_CATEGORIES } from "@/lib/listingCategories";
import { getListingPriceDisplay, isPublicListingVisible } from "@/lib/listingDisplay";
import { useShuffleBucket, seededHash } from "@/lib/shuffle";
import { WatchTutorial } from "@/components/WatchTutorial";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { MarketQuickView } from "@/components/MarketQuickView";
import { MarketListingCard } from "@/components/MarketListingCard";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { Button } from "@/components/ui/button";
import { SaveSearchButton } from "@/components/SaveSearchButton";
import { filterFields, retainCommonFilters, GENERAL_CONDITIONS } from "@/lib/marketplaceDepartments";
import { searchMarketplace } from "@/lib/marketplaceSearch";
import { LOT_FORMAT } from "@/lib/bulkLots";
import { SHOPPING_DEPARTMENTS } from '@/lib/categoryShoppingConfig';
import { interleaveBoosts, type BoostCandidate } from "@/lib/listingBoosts";
import { trendingMarketOrder, useTrendingMarket } from "@/components/HomeRows";
import { useExpiryTick } from "@/components/PromoCountdown";
import { HERO_TILES, TRADING_CARD_CATEGORIES, categoryKey, categoryNamedBy, heroTile, inCategories } from "@/lib/homeHeroLinks";
import { MarketBazaarShelf } from "@/components/MarketBazaarShelf";
import { MarketHubShelf } from "@/components/MarketHubShelf";
import { BAZAAR_DEPT } from "@/components/DepartmentChoiceDialog";
import { BAZAAR_DEPARTMENTS, type BazaarDepartment } from "@/lib/bazaarDepartments";
import { EmptyPanel } from "@/components/PageKit";
import { buildSequence, rememberListingSequence } from "@/lib/listingSequence";

export const Route = createFileRoute("/market/")({
  validateSearch: zodValidator(z.object({ q: z.string().optional(), hero: z.string().optional(), department: z.string().optional(), category: z.string().optional(), filters: z.record(z.string(), z.string()).optional(), sort: z.string().optional(), page: z.number().optional() })),
  head: () => ({ meta: [
    { title: "Marketplace — PullBid Live" },
    { name: "description", content: "Browse products, collectibles, auctions and offers across every PullBid Live department." },
    { property: "og:title", content: "Marketplace — PullBid Live" },
    { property: "og:description", content: "Find products and collectibles from PullBid Live sellers." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Market,
});

type Sort = "shuffled" | "newest" | "price_asc" | "price_desc" | "ending_soon" | "fast_shipping";
type ListingFilter = "all" | "auction" | "buy_now" | "make_offer" | "for_trade" | "ending_soon" | "trending" | "newly_listed";

// Shuffle seed rotates every 5 minutes (see @/lib/shuffle).

/** The last results shown, kept while the browser tab is open, so coming back from an item shows the same list at once and the page can return to where it was. */
let lastMarket: { key: string; items: any[]; total: number; closeMatches: boolean } | null = null;
/** History entries of this page already seen: coming back to one restores its place instead of jumping to the results. */
const seenEntries = new Set<string>();

function Market() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const searchKey = JSON.stringify(search);
  const remembered = lastMarket?.key === searchKey ? lastMarket : null;
  const [items, setItems] = useState<any[]>(remembered?.items ?? []);
  const [loading, setLoading] = useState(!remembered);
  const entryKey = useRouterState({ select: (st) => (st.location.state as { __TSR_key?: string; key?: string }).__TSR_key ?? (st.location.state as { key?: string }).key ?? '' });
  const navigate = useNavigate({ from: '/market/' });
  const q = search.q ?? '';
  // A hero category (Collectibles, Trading Cards, …) narrows this same page; it never opens another one.
  const tile = heroTile(search.hero);
  const department = tile ? (tile.department ?? 'all') : SHOPPING_DEPARTMENTS.some(d => d.value === search.department) ? search.department ?? 'all' : 'all';
  /** Marketplace has no department for this category (Beauty): only PB Bazaar has items. */
  const noMarketDepartment = !!tile && tile.department === null;
  const filters = search.filters ?? {};
  const page = Math.max(1, search.page ?? 1);
  const [total, setTotal] = useState(remembered?.total ?? 0);
  const [closeMatches, setCloseMatches] = useState(remembered?.closeMatches ?? false);
  const [searchError, setSearchError] = useState('');
  const readVersion = useRef(0);
  const update = (next: Partial<typeof search>) => navigate({ search: prev => ({ ...prev, ...next, page: next.page ?? 1 }), replace: true, resetScroll: false });
  const setQ = (q: string) => update({ q });
  const setCategory = (category: string) => update({ category });
  const category = search.category ?? 'all';
  const sort = (search.sort ?? 'shuffled') as Sort;
  const setSort = (sort: Sort) => update({ sort });
  const listingFilter = (filters.kind ?? 'all') as ListingFilter;
  const setListingFilter = (kind: ListingFilter) => update({ filters: { ...filters, kind } });
  // Categories are compared by meaning ("pokemon" and "Pokémon" are one category), so they are matched here, not by exact text in the database.
  const groupKeys: readonly string[] | undefined = category !== 'all' ? [category] : tile?.categories;
  const groupSignature = groupKeys?.join(',') ?? '';
  const inGroup = (l: { category?: string | null; department?: string | null }) => !groupKeys || ((l.department ?? 'collectibles') === 'collectibles' && inCategories(l, groupKeys));
  async function readMarket() {
    if (noMarketDepartment) return { items: [] as any[], total: 0, closeMatches: false };
    const sent = { ...filters, ...(tile?.type ? { type: tile.type } : {}), sort };
    if (!groupKeys) {
      const typed = await searchMarketplace(q, department, sent, page);
      // Words that name a category ("pokemon" for Pokémon) also bring that category's listings, whatever their titles say.
      const named = page === 1 && (department === 'all' || department === 'collectibles') ? categoryNamedBy(q) : undefined;
      if (!named) return typed;
      const more = (await searchMarketplace('', 'collectibles', sent, 1, 60)).items.filter((l) => inCategories(l, [named]) && !typed.items.some((t) => t.id === l.id));
      return { items: [...typed.items, ...more], total: typed.total + more.length, closeMatches: typed.closeMatches };
    }
    // A category group is read in up to three batches of the department and narrowed by meaning.
    const all: any[] = [];
    for (let batch = 1; batch <= 3; batch++) {
      const r = await searchMarketplace(q, department, sent, batch, 60);
      all.push(...r.items);
      if (batch * 60 >= r.total) break;
    }
    const items = all.filter(inGroup);
    return { items, total: items.length, closeMatches: false };
  }
  /** Set by a hero choice: once the new results are in, line the page up with them again in case the list changed height on the way down. */
  const alignAfterLoad = useRef(false);
  const toResults = (smooth: boolean) => document.getElementById('market-listings')?.scrollIntoView({ behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'start' });
  /** A category chosen in the hero glides down to its results; the chips above the results already sit there, so they leave the page where it is. */
  const selectHero = (key: string, from: 'hero' | 'chips' = 'hero') => {
    void update({ hero: key === 'more' ? undefined : key, department: undefined, category: 'all', filters: retainCommonFilters(filters) });
    if (from === 'hero') { toResults(true); alignAfterLoad.current = true; }
  };
  // Arriving by a shared link with a category already chosen shows its results straight away; coming back to this page keeps its own place.
  useEffect(() => {
    const returning = !!entryKey && seenEntries.has(entryKey);
    if (entryKey) seenEntries.add(entryKey);
    if ((search.hero || search.q || (search.department && search.department !== 'all') || (search.category && search.category !== 'all')) && !returning) toResults(false);
  }, []);
  useEffect(() => { if (!loading && alignAfterLoad.current) { alignAfterLoad.current = false; toResults(true); } }, [loading]);
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [quickView, setQuickView] = useState<any | null>(null);
  const seed = useShuffleBucket();

  async function loadMarket() {
    const version = ++readVersion.current;
    setLoading(true);
    try {
      const result = await readMarket();
      if (version !== readVersion.current) return;
      setItems(result.items);
      setTotal(result.total);
      setCloseMatches(result.closeMatches);
      setSearchError('');
    } catch (error) { if (version === readVersion.current) {setItems([]);setTotal(0);setSearchError(error instanceof Error ? error.message : 'Search unavailable');} }
    finally { if (version === readVersion.current) setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    const version = ++readVersion.current;
    // Coming back to results already on screen refreshes them quietly, so the list never blinks away and the page keeps its place.
    if (lastMarket?.key !== searchKey) setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const result = await readMarket();
        if (active && version === readVersion.current) { lastMarket = { key: searchKey, ...result }; setItems(result.items); setTotal(result.total); setCloseMatches(result.closeMatches); setSearchError(''); }
      } catch (error) { if (active && version === readVersion.current) {setItems([]);setTotal(0);setSearchError(error instanceof Error ? error.message : 'Search unavailable');} }
      finally { if (active && version === readVersion.current) setLoading(false); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [q, department, category, groupSignature, tile?.type, noMarketDepartment, JSON.stringify(filters), sort, page]);

  // Realtime: new listings, bid bumps, and sold-outs reflect across the marketplace
  useRealtimeTable(
    { name: "market-listings", table: "listings", debounceMs: 500 },
    () => loadMarket()
  );

  const visible = useMemo(() => {
    let arr = [...items];
    // Apply listing type filter
    switch (listingFilter) {
      case "auction":
        arr = arr.filter((l) => l.is_auction);
        break;
      case "buy_now":
        arr = arr.filter((l) => !l.is_auction && (l.price ?? 0) > 0);
        break;
      case "for_trade":
        arr = arr.filter((l) => l.listing_type === "trade");
        break;
      case "make_offer":
        arr = arr.filter((l) => {
          const d = getListingPriceDisplay(l, true);
          return d.kind === "offer";
        });
        break;
      case "ending_soon":
        arr = arr.filter((l) => l.auction_ends_at && new Date(l.auction_ends_at).getTime() - Date.now() < 24 * 3600 * 1000);
        arr = arr.sort((a, b) => new Date(a.auction_ends_at).getTime() - new Date(b.auction_ends_at).getTime());
        break;
      case "trending": // Trending has its own ordered list below (paid, free, then organic).
        break;
      case "newly_listed":
        arr = arr.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        break;
      default:
        break;
    }
    const priceOf = (l: any) => getListingPriceDisplay(l).amount;
    switch (sort) {
      case "price_asc": arr = [...arr].sort((a, b) => priceOf(a) - priceOf(b)); break;
      case "price_desc": arr = [...arr].sort((a, b) => priceOf(b) - priceOf(a)); break;
      case "ending_soon":
        arr = [...arr].sort((a, b) => {
          const ae = a.auction_ends_at ? new Date(a.auction_ends_at).getTime() : Infinity;
          const be = b.auction_ends_at ? new Date(b.auction_ends_at).getTime() : Infinity;
          return ae - be;
        });
        break;
      case "shuffled":
        arr = [...arr].sort((a, b) => seededHash(a.id, seed) - seededHash(b.id, seed));
        break;
      default: break;
    }
    return arr;
  }, [items, q, sort, category, seed, listingFilter]);

  // Sponsored listings: capped share of the feed, fair rotation, never back-to-back from one seller.
  const [boosts, setBoosts] = useState<BoostCandidate[]>([]);
  const [feedPercent, setFeedPercent] = useState(10);
  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase.rpc("public_listing_boosts", { _department: department }),
      supabase.rpc("public_boost_feed_percent"),
    ]).then(([b, s]) => { if (!live) return; setBoosts(((b.data as unknown) as BoostCandidate[]) ?? []); if (typeof s.data === "number") setFeedPercent(s.data); });
    return () => { live = false; };
  }, [department, seed]);
  const feed = useMemo(() => {
    const boostsHere = noMarketDepartment ? [] : groupKeys ? boosts.filter((b) => groupKeys.includes(categoryKey(b.category))) : boosts;
    return interleaveBoosts(visible as any[], boostsHere, { feedPercent, seed, interests: category !== 'all' ? [category] : [] }) as any[];
  }, [visible, boosts, feedPercent, seed, category, groupSignature, noMarketDepartment]);

  // Trending (View All): the same three-level order as Home, narrowed by department, category and search text.
  const inTrending = listingFilter === "trending";
  const trendingQ = useTrendingMarket(inTrending);
  // An expired promotion leaves the Trending view the moment it ends, without a refresh.
  const trendingTick = useExpiryTick([...(trendingQ.data?.paid ?? []), ...(trendingQ.data?.free ?? [])].map((l) => l.boost_ends_at));
  const trendingFeed = useMemo(() => {
    if (!inTrending) return [] as any[];
    const text = q.trim().toLowerCase();
    return trendingMarketOrder(trendingQ.data, { limit: 60, seed, now: trendingTick, allowed: (l) =>
      !noMarketDepartment && (department === 'all' || (l.department ?? 'collectibles') === department) && inGroup(l) && (!text || l.title.toLowerCase().includes(text)),
    }).map((r) => ({ ...r.item, promoted: r.promoted, trend_tier: r.tier }));
  }, [inTrending, trendingQ.data, seed, department, category, groupSignature, noMarketDepartment, q, trendingTick]);
  const shown: any[] = inTrending ? trendingFeed : feed;
  const busy = inTrending ? trendingQ.isPending : loading;
  const failed = inTrending ? (trendingQ.isError ? 'Trending products couldn’t load.' : '') : searchError;
  const shownTotal = inTrending ? trendingFeed.length : total;
  // The list on screen, in this order, is what a listing page steps through with its previous and next arrows.
  const shownIds = shown.map((l) => String(l.id)).join(',');
  useEffect(() => {
    if (busy || !shownIds) return;
    const plain = !inTrending && !groupKeys && listingFilter === 'all';
    rememberListingSequence(buildSequence(shownIds.split(','), plain ? total : 0, plain ? (page - 1) * 40 : 0,
      plain ? { q, department, filters: { ...filters, ...(tile?.type ? { type: tile.type } : {}), sort }, page: page + 1, seed: sort === 'shuffled' ? seed : null } : null));
  }, [shownIds, busy, total, page]);

  const trendingCount = items.filter((l) => l.is_auction && (l.current_bid || 0) > (l.starting_bid || 0)).length;
  const endingSoonCount = items.filter((l) => {
    if (!l.auction_ends_at) return false;
    const ms = new Date(l.auction_ends_at).getTime() - Date.now();
    return ms > 0 && ms < 24 * 3600 * 1000;
  }).length;


  const departmentLabel = tile?.label ?? SHOPPING_DEPARTMENTS.find((d) => d.value === department)?.label;
  const activeFilters = Object.entries(filters).filter(([k, v]) => k !== 'sort' && v && v !== 'all').length + (category !== 'all' ? 1 : 0);
  const narrowed = !!q || !!tile || department !== 'all' || activeFilters > 0;
  const sortOptions: { key: Sort; label: string }[] = [
    { key: "shuffled", label: "Featured" },
    { key: "newest", label: "Newest" },
    { key: "price_asc", label: "Lowest price" },
    { key: "price_desc", label: "Highest price" },
    { key: "ending_soon", label: "Ending soon" },
  ];
  const kindOptions: { key: ListingFilter; label: string }[] = [
    { key: "all", label: "All listings" },
    { key: "buy_now", label: "Buy now" },
    { key: "auction", label: "Auction" },
    { key: "make_offer", label: "Offers" },
    { key: "for_trade", label: "Trade" },
    { key: "ending_soon", label: "Ending soon" },
    { key: "trending", label: "Trending" },
    { key: "newly_listed", label: "New" },
  ];
  // Filters follow the chosen category: card set, number and grading only where cards are being shown.
  const cardContext = department === 'collectibles' && (tile ? tile.key === 'trading-cards' : true) || (category !== 'all' && (TRADING_CARD_CATEGORIES as readonly string[]).includes(category));
  const detailKeys = tile && department === 'collectibles' && !cardContext ? ['brand'] : [...filterFields(department), ...(cardContext ? ['set', 'number'] : [])];
  const conditions = cardContext ? ['NM', 'LP', 'MP', 'Damaged'] : department === 'all' ? [...GENERAL_CONDITIONS, 'NM', 'LP', 'MP', 'Damaged'] : department === 'collectibles' ? [...GENERAL_CONDITIONS, 'NM', 'LP', 'MP', 'Damaged'] : GENERAL_CONDITIONS;
  const typeOptions = LISTING_CATEGORIES.filter((c) => !tile?.categories || tile.categories.includes(c.value));
  // PB Bazaar products for the same category sit below the seller listings, never among them.
  const mappedBazaar = BAZAAR_DEPT[department];
  const bazaarShelf: { dept: BazaarDepartment; search?: string } | undefined = tile ? tile.bazaar
    : mappedBazaar && (BAZAAR_DEPARTMENTS as readonly string[]).includes(mappedBazaar) ? { dept: mappedBazaar as BazaarDepartment } : undefined;
  const fieldClass = "mt-1 block w-full rounded-lg bg-input px-3 py-2 text-sm text-foreground ring-1 ring-border/60 outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40";
  // A short grid is finished with useful shortcuts instead of blank space.
  const shortcuts = [
    { to: "/sell" as const, icon: Plus, title: "Have something to sell?", text: "List vehicles, electronics, tools, fashion, collectibles and more.", cta: "List an item" },
    { to: "/live" as const, icon: Radio, title: "Shop live shows", text: "Watch sellers show items on camera and bid in real time.", cta: "See live shows" },
    { to: "/favorites" as const, icon: Heart, title: "Your saved items", text: "Keep an eye on listings you liked and come back when you're ready.", cta: "Open saved items" },
  ].slice(0, !loading && !searchError && page === 1 && !inTrending && feed.length > 0 ? Math.max(0, 4 - feed.length) : 0);

  return (
    <AppShell fullBleed>
      {/* The premium hero replaces the old Marketplace introduction, search bar and category strips. */}
      <HomeHero signedIn={!!user} market={{ query: q, onQuery: setQ, listingsId: "market-listings", exploreId: "explore-pullbid", category: tile?.key ?? "", onCategory: selectHero }} extras={<HeroStats />} />
      {/* The results area is always at least one screen tall, so a short or still-loading list never pulls the page upward when the category changes. */}
      <div id="market-listings" className={`mx-auto w-full max-w-7xl scroll-mt-4 px-4 py-4 lg:px-6 min-h-[100svh]`}>
        {/* Sticky filters, department, saved searches, saved items, How It Works and selling */}
        <div className="sticky top-0 z-20 -mx-4 mb-4 border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70 lg:-mx-6 lg:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <label className="min-w-0 flex-1 basis-40 sm:flex-none sm:basis-56">
              <span className="sr-only">Department</span>
              <select aria-label="Marketplace department" value={department} onChange={(e) => update({ hero: undefined, department: e.target.value, category: 'all', filters: retainCommonFilters(filters) })}
                className="h-9 w-full rounded-full bg-input/60 px-3 text-sm font-semibold text-foreground ring-1 ring-border/60 outline-hidden focus-visible:ring-2 focus-visible:ring-ring/40">
                <option value="all">All departments</option>
                {SHOPPING_DEPARTMENTS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </label>
            <Button variant="outline" size="sm" className="shrink-0 rounded-full" onClick={() => setFilterOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" />
              <span>Filters</span>
              {activeFilters > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{activeFilters}</span>}
            </Button>
            <div className="shrink-0"><SaveSearchButton query={q} department={department} maxPrice={filters.max_price} /></div>
            <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
              <Link to="/saved-searches" aria-label="Saved searches"><Search className="h-4 w-4" /><span className="hidden md:inline">Saved searches</span></Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
              <Link to="/favorites" aria-label="Saved items"><Heart className="h-4 w-4" /><span className="hidden md:inline">Saved</span></Link>
            </Button>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <WatchTutorial routePath="/market" label="How it works" />
              <Button asChild size="sm" className="tap-area"><Link to="/sell"><Plus className="h-4 w-4" /> Sell an item</Link></Button>
            </div>
          </div>
        </div>

        {/* Category chips: the same categories as the hero tiles, to switch or clear without scrolling back up. */}
        <nav aria-label="Marketplace categories" className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:-mx-6 lg:px-6">
          <button type="button" aria-pressed={!tile} onClick={() => selectHero('more', 'chips')}
            className={`tap-area shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition ${!tile ? 'bg-gold text-gold-foreground ring-gold' : 'bg-card text-foreground ring-border hover:ring-gold/60'}`}>All categories</button>
          {HERO_TILES.filter((t) => t.key !== 'more').map((t) => (
            <button key={t.key} type="button" aria-pressed={tile?.key === t.key} data-market-chip={t.key} onClick={() => selectHero(tile?.key === t.key ? 'more' : t.key, 'chips')}
              className={`tap-area inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition ${tile?.key === t.key ? 'bg-gold text-gold-foreground ring-gold' : 'bg-card text-foreground ring-border hover:ring-gold/60'}`}>
              {t.label}{tile?.key === t.key && <X className="h-3 w-3" aria-label="Clear category" />}
            </button>
          ))}
        </nav>

        {/* Results heading */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 data-testid="market-results-heading" className="text-base font-bold">{inTrending ? (departmentLabel ? `Trending in ${departmentLabel}` : 'Trending Marketplace') : departmentLabel ? `${departmentLabel} · Marketplace sellers` : 'All listings'}</h2>
            {!busy && <span className="text-xs text-muted-foreground">{shownTotal} {shownTotal === 1 ? 'listing' : 'listings'}</span>}
            {trendingCount > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary"><Flame className="h-3 w-3" /> {trendingCount} with bids</span>}
            {endingSoonCount > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive"><Clock className="h-3 w-3" /> {endingSoonCount} ending in 24h</span>}
            {narrowed && <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => update({ q: '', hero: undefined, department: 'all', category: 'all', filters: {}, sort: 'shuffled' })}><X className="h-3 w-3" /> Clear all</Button>}
          </div>
          <div className="relative">
            <button
              onClick={() => setSortOpen((v) => !v)}
              aria-haspopup="listbox" aria-expanded={sortOpen}
              className="flex items-center gap-1 rounded-full bg-input/60 px-3 py-1.5 text-xs font-semibold ring-1 ring-border/60 hover:bg-muted/70"
            >
              <span className="text-muted-foreground">Sort:</span> {sortOptions.find((s) => s.key === sort)?.label ?? 'Featured'}
              <ChevronDown className={`h-3 w-3 transition ${sortOpen ? "rotate-180" : ""}`} />
            </button>
            {sortOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setSortOpen(false)} />
                <div role="listbox" className="absolute right-0 top-full z-20 mt-1 w-44 rounded-xl border border-border/60 bg-card p-1.5 shadow-[var(--shadow-lg)]">
                  {sortOptions.map((s) => (
                    <button
                      key={s.key} role="option" aria-selected={sort === s.key}
                      onClick={() => { setSort(s.key); setSortOpen(false); }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${sort === s.key ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}
                    >
                      <span className="flex-1">{s.label}</span>
                      {sort === s.key && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {failed && <p role="alert" className="mb-3 text-sm text-destructive">{failed} <Button variant="ghost" size="sm" onClick={() => (inTrending ? void trendingQ.refetch() : void loadMarket())}>Retry</Button></p>}

        {!busy && !failed && !inTrending && closeMatches && shown.length > 0 && <p role="status" className="mb-3 text-sm text-muted-foreground">{tx("Nothing matched exactly, so these are the closest matches.")}</p>}

        {busy && (
          <div className="pb-product-grid">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-xl bg-card ring-1 ring-border/60 shadow-[var(--shadow-card)]">
                <div className="aspect-[4/5] animate-pulse bg-muted" />
                <div className="space-y-2 p-3">
                  <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        )}

        {noMarketDepartment && tile && (
          <EmptyPanel icon={Tag} compact title={`Marketplace sellers have no ${tile.label} department yet`}>PB Bazaar carries {tile.label.toLowerCase()} products, shown below.</EmptyPanel>
        )}

        {!busy && !failed && !noMarketDepartment && shown.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 px-4 py-12 text-center">
            <Tag className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-semibold">{inTrending ? 'Nothing is trending right now' : tile && !q && activeFilters === 0 ? `No seller listings in ${tile.label} right now` : narrowed ? 'No listings match' : 'No active listings available'}</p>
            <p className="mt-1 text-xs text-muted-foreground">{inTrending ? 'Promoted listings and listings several members are bidding on, saving or buying appear here.' : narrowed ? 'Try another category or clear your search.' : 'Listings appear here when sellers publish or renew available inventory.'}</p>
            <Button asChild size="sm" className="mt-4"><Link to="/sell"><Plus className="h-4 w-4" /> Sell an item</Link></Button>
          </div>
        )}

        {!busy && !failed && shown.length > 0 && (
          <div className="pb-product-grid" {...(inTrending ? { 'data-testid': 'market-trending' } : {})}>
            {shown.map((l) => (
              <MarketListingCard key={l.sponsored && l.boost_id ? `sp-${l.boost_id}` : l.id} listing={l} onQuickView={setQuickView} />
            ))}
            {shortcuts.map((s) => (
              <Link key={s.to} to={s.to} className="flex min-w-0 flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border bg-card/40 p-4 text-center transition hover:border-primary/60 hover:bg-card">
                <div>
                  <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary"><s.icon className="h-5 w-5" /></span>
                  <p className="mt-3 text-sm font-bold">{s.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{s.text}</p>
                </div>
                <span className="text-xs font-bold text-primary">{s.cta} →</span>
              </Link>
            ))}
          </div>
        )}

        {!inTrending && !groupKeys && (total > 40 || page > 1) && (
          <div className="mt-6 flex items-center justify-center gap-3">
            <Button variant="outline" disabled={page <= 1 || loading} onClick={() => update({ page: page - 1 })}>Previous</Button>
            <span className="text-xs text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / 40))}</span>
            <Button variant="outline" disabled={page * 40 >= total || loading} onClick={() => update({ page: page + 1 })}>Next</Button>
          </div>
        )}
        {/* Three separate sections, always in this order: seller listings above, then PB Store, then PB Bazaar. Each shows only products that fit the chosen category or search. */}
        {!inTrending && <MarketHubShelf query={q} department={department} categories={groupKeys} typed={!!tile?.type} label={departmentLabel} />}
        {!inTrending && (() => {
          const words = [bazaarShelf?.search, q].filter(Boolean).join(' ');
          // A Marketplace department PB Bazaar has no counterpart for shows no products rather than unrelated ones.
          const unmatched = !bazaarShelf && department !== 'all';
          return unmatched ? <MarketBazaarShelf key="none" search={departmentLabel ?? department} label={departmentLabel} />
            : <MarketBazaarShelf key={`${bazaarShelf?.dept ?? 'all'}-${words}`} dept={bazaarShelf?.dept} {...(words ? { search: words } : {})} label={departmentLabel} />;
        })()}
      </div>

      <ExplorePullBid id="explore-pullbid" />

      <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-sm">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Narrow {departmentLabel ?? 'all departments'} by type, price and details.</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-5">
            <div>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">Listing type</p>
              <div className="flex flex-wrap gap-1.5">
                {kindOptions.map((f) => (
                  <button key={f.key} type="button" aria-pressed={listingFilter === f.key} onClick={() => setListingFilter(f.key)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${listingFilter === f.key ? "bg-primary text-primary-foreground ring-primary" : "bg-card text-foreground ring-border hover:bg-muted"}`}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-card px-3 py-2.5 ring-1 ring-border/60">
              <span className="min-w-0"><span className="block text-sm font-semibold">Bulk lots only</span><span className="block text-xs text-muted-foreground">Several items sold together for one price.</span></span>
              <input type="checkbox" aria-label="Bulk lots only" className="size-4 shrink-0 accent-primary" checked={filters.sale_format === LOT_FORMAT} onChange={e => update({ filters: { ...filters, sale_format: e.target.checked ? LOT_FORMAT : '' } })} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              {['min_price', 'max_price', ...detailKeys].map(key => {
                const label = key === 'min_price' ? 'Min price ($)' : key === 'max_price' ? 'Max price ($)' : key.replaceAll('_', ' ');
                return <label key={key} className="text-xs font-semibold capitalize text-muted-foreground">{label}
                  <input aria-label={`Filter ${key.replaceAll('_',' ')}`} value={filters[key] ?? ''} type={['min_price','max_price','year','max_mileage'].includes(key) ? 'number' : 'text'} min="0" className={fieldClass} onChange={e => update({ filters: { ...filters, [key]: e.target.value } })}/>
                </label>;
              })}
            </div>
            <label className="block text-xs font-semibold text-muted-foreground">Condition
              <select aria-label="Filter condition" value={filters.condition ?? ''} className={fieldClass} onChange={e => update({ filters: {...filters,condition:e.target.value} })}>
                <option value="">All conditions</option>{conditions.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            {(department === 'all' || department === 'collectibles') && typeOptions.length > 1 && (
              <label className="block text-xs font-semibold text-muted-foreground">Collectible type
                <select aria-label="Filter collectible type" value={category} className={fieldClass} onChange={e => setCategory(e.target.value)}>
                  <option value="all">All types</option>{typeOptions.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => update({ category: 'all', filters: {} })}>Clear filters</Button>
            <Button onClick={() => setFilterOpen(false)}>Show {total} {total === 1 ? 'listing' : 'listings'}</Button>
          </div>
        </SheetContent>
      </Sheet>

      <MarketQuickView
        listing={quickView}
        open={!!quickView}
        onOpenChange={(v) => { if (!v) setQuickView(null); }}
      />
    </AppShell>
  );
}
