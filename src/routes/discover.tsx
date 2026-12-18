import { EarlyMemberMark } from "@/components/EarlyMemberMark";
import { WithActivity } from "@/components/ActivityDot";
import { StorageImage } from '@/components/StorageMedia';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { FollowButton } from "@/components/FollowButton";
import { Calendar, Clapperboard, Clock, Flame, GalleryHorizontalEnd, Gem, MessagesSquare, Radio, Search, ShieldCheck, ShoppingBag, Sparkles, Store, Tag, Users, X, Zap } from "lucide-react";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { searchMarketplace } from "@/lib/marketplaceSearch";
import { usePersonalProfileLinks } from "@/hooks/usePersonalProfileLinks";
import { HomeNote, HomeSection, HOME_ROW, RailEnd } from "@/components/HomeSection";
import { usePbStoreOpen } from "@/hooks/usePbStoreOpen";
import { HomeMarketNew, HomePbHub, HomePublicVault, HomeTrendingMarket, ListingCard, type HomeListingRow } from "@/components/HomeRows";
import { HomeBazaar, HomeUpcomingShows } from "@/components/HomeMoreRows";
import { HomeLiveNow } from "@/components/HomeLiveNow";
import { HomeRecentlySold } from "@/components/HomeDiscoveryRows";
import { HomeSocialPreview } from "@/components/HomeSocialPreview";
import { HomeReels } from "@/components/HomeReels";
import { SearchTermContext, categoriesNamedBy, searchEmptyText } from "@/lib/searchTerm";
import { inCategories } from "@/lib/homeHeroLinks";

const searchSchema = z.object({
  q: fallback(z.string(), "").default(""),
});

// Demonstration and store-review accounts never appear as real sellers or suggestions.
function notDemoUser(u: { username?: string | null }) {
  return !/^(demo|reviewer)[_-]/i.test(u.username ?? "");
}

export const Route = createFileRoute("/discover")({
  component: DiscoverPage,
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title: "Search — PullBid Live" },
      { name: "description", content: "Search live shows, people, stores, Marketplace listings, PB Store, PB Bazaar, public Vaults, community posts and Reels on PullBid Live." },
      { property: "og:title", content: "Search — PullBid Live" },
      { property: "og:description", content: "Find live shows, people, stores and products across PullBid Live." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

const RECENT_KEY = "pbl_recent_searches";

type UserRow = {
  id: string;
  username: string;
  avatar_url: string | null;
  shop_name?: string | null;
  full_name?: string | null;
  seller_status?: string | null;
  live_verified?: boolean | null;
  follower_count?: number;
  recent_sales?: number;
  mutual_count?: number;
};


type QueueHit = { id: string; title: string; starting_bid: number; stream_id: string; stream_title: string };

/** Marketplace listings that fit the search: by their own words, and by the category the words name ("pokemon" brings Pokémon listings whatever their titles say). */
function SearchMarketplace({ term }: { term: string }) {
  const q = useQuery({
    queryKey: ["search-marketplace", term], staleTime: 30_000,
    queryFn: async () => {
      const typed = (await searchMarketplace(term, "all", {}, 1, 20)).items;
      const named = categoriesNamedBy(term);
      if (!named) return typed;
      const more = (await searchMarketplace("", "collectibles", {}, 1, 60)).items.filter((l) => inCategories(l, named) && !typed.some((t) => t.id === l.id));
      return [...typed, ...more];
    },
  });
  if (q.isPending) return <HomeNote icon={Tag} role="status">Searching the Marketplace…</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">Marketplace results couldn’t load.</HomeNote>;
  if (!q.data.length) return <HomeNote icon={Tag}>{searchEmptyText(term, "")}</HomeNote>;
  return <div className={HOME_ROW} data-testid="search-marketplace">{q.data.slice(0, 10).map((l) => <ListingCard key={l.id} l={l as HomeListingRow} methods />)}<RailEnd /></div>;
}

/** Members and stores whose username, name or store name fits the search (the privacy-filtered people search). */
function SearchPeople({ term, onOpen }: { term: string; onOpen: (username: string) => void }) {
  const q = useQuery({
    queryKey: ["search-people", term], staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("search_users", { _query: term.replace(/^@+/, ""), _limit: 25 });
      if (error) throw new Error("People search is unavailable.");
      return ((data ?? []) as UserRow[]).filter(notDemoUser);
    },
  });
  if (q.isPending) return <HomeNote icon={Users} role="status">Searching people and stores…</HomeNote>;
  if (q.isError) return <HomeNote role="alert" tone="error">People and stores couldn’t load.</HomeNote>;
  if (!q.data.length) return <HomeNote icon={Users}>{searchEmptyText(term, "")}</HomeNote>;
  return <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3" data-testid="search-people">{q.data.slice(0, 12).map((u) => <UserRow key={u.id} u={u} onOpen={onOpen} />)}</ul>;
}

/** Items waiting in a live show's auction line that fit the search, shown under Live Now so the show can be opened. */
function SearchLiveItems({ term }: { term: string }) {
  const q = useQuery({
    queryKey: ["search-live-items", term], staleTime: 30_000,
    queryFn: async (): Promise<QueueHit[]> => {
      const like = `%${term.replace(/[%_,()]/g, " ")}%`;
      const { data: items } = await supabase.from("auction_queue").select("id,title,starting_bid,stream_id,status").ilike("title", like).in("status", ["queued", "running"]).limit(40);
      const ids = [...new Set((items ?? []).map((i) => i.stream_id))];
      if (!ids.length) return [];
      const { data: streams } = await supabase.from("live_streams").select("id,title").in("id", ids).eq("status", "live").eq("is_demo", false).eq("is_private", false);
      const open = new Map((streams ?? []).map((st) => [st.id, st.title]));
      return (items ?? []).filter((i) => open.has(i.stream_id)).map((i) => ({ id: i.id, title: i.title, starting_bid: Number(i.starting_bid ?? 0), stream_id: i.stream_id, stream_title: open.get(i.stream_id) ?? "" }));
    },
  });
  if (!q.data?.length) return null;
  return (
    <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2" data-testid="search-live-items">
      {q.data.slice(0, 6).map((h) => (
        <li key={h.id}><Link to="/live/$id" params={{ id: h.stream_id }} className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm hover:border-primary/60">
          <Zap className="h-4 w-4 shrink-0 text-highlight" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{h.title}</span> <span className="text-muted-foreground">· in {h.stream_title}</span></span>
          {h.starting_bid > 0 && <span className="shrink-0 text-xs font-bold text-primary">from ${h.starting_bid.toFixed(2)}</span>}
        </Link></li>
      ))}
    </ul>
  );
}

function DiscoverPage() {
  const pbStoreOpen = usePbStoreOpen();
  const personalLinks = usePersonalProfileLinks();
  // The words searched for live in the address, so the main search bar, Back and Forward all show the same results.
  const term = (Route.useSearch().q ?? "").trim().slice(0, 200);
  const [trending, setTrending] = useState<UserRow[]>([]);
  const [suggested, setSuggested] = useState<UserRow[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) setRecent(JSON.parse(raw).slice(0, 8));
    } catch {}
    (supabase.rpc as any)("trending_sellers", { _limit: 12 }).then(({ data }: any) => setTrending((data || []).filter(notDemoUser)));
    supabase.auth.getSession().then(({ data: s }) => {
      if (!s.session) return;
      (supabase.rpc as any)("suggested_users", { _limit: 12 }).then(({ data }: any) => setSuggested((data || []).filter(notDemoUser)));
    });
  }, []);
  useEffect(() => { if (term) saveRecent(term); }, [term]);

  function saveRecent(value: string) {
    const t = value.trim();
    if (!t) return;
    setRecent((old) => {
      const next = [t, ...old.filter((r) => r.toLowerCase() !== t.toLowerCase())].slice(0, 8);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }
  function clearRecents() {
    setRecent([]);
    try { localStorage.removeItem(RECENT_KEY); } catch {}
  }
  const searchFor = (value: string) => void navigate({ to: "/discover", search: value ? { q: value } : {} } as never);

  function openProfile(username: string) {
    if (personalLinks) navigate({ to: "/preview/personal-profile-candidate", search: { username } });
    else navigate({ to: "/seller/$username", params: { username } });
  }

  return (
    <AppShell fullBleed>
      <div className="mx-auto w-full max-w-7xl px-4 pt-4 lg:px-6">
        <div className="flex flex-col gap-3 border-b border-border/60 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-black tracking-tight lg:text-3xl">{term ? <>Search results for “{term}”</> : "Explore PullBid Live"}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{term ? "Every section below shows only what fits your search. Use the search bar above to search again." : "Use the search bar above to find live shows, people, stores, products, Vaults, posts and Reels."}</p>
          </div>
          {term && <button type="button" onClick={() => searchFor("")} className="inline-flex min-h-11 shrink-0 items-center gap-1 self-start rounded-full border border-border px-3 text-sm font-semibold hover:border-primary/60"><X className="h-4 w-4" aria-hidden="true" />Clear search</button>}
        </div>

        {!term && recent.length > 0 && (
          <section className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"><Clock className="h-3.5 w-3.5" /> Recent searches</h2>
              <button onClick={clearRecents} className="min-h-11 px-2 text-xs font-semibold text-primary hover:underline">Clear</button>
            </div>
            <div className="flex flex-wrap gap-2">
              {recent.map((r) => (
                <button key={r} onClick={() => searchFor(r)} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-card px-3 text-sm font-semibold hover:border-primary/60"><Search className="h-3.5 w-3.5" aria-hidden="true" />{r}</button>
              ))}
            </div>
          </section>
        )}
      </div>

      {term ? (
        // The same sections as the homepage, each keeping only what fits the search; every section stays visible, with a short note when it has nothing.
        <SearchTermContext.Provider value={term}>
          <div className="mt-4" data-testid="search-sections">
            <HomeSection title="Live Now" subtitle="Shows on air that fit your search" icon={Radio} accent="live"><HomeLiveNow interests={[]} /><SearchLiveItems term={term} /></HomeSection>
            <HomeSection title="Upcoming Live Shows" subtitle="Scheduled shows, the nearest start first" icon={Calendar} accent="live"><HomeUpcomingShows /></HomeSection>
            <HomeSection title="People & Stores" subtitle="Members and stores by username, name or store name" icon={Users}><SearchPeople term={term} onOpen={openProfile} /></HomeSection>
            <HomeSection title="Marketplace" subtitle="Seller listings that fit your search" icon={Tag} to="/market" search={{ q: term }} seeAllLabel="View All" endLabel="View All Marketplace Results"><SearchMarketplace term={term} /></HomeSection>
            <HomeSection title="Marketplace · Recently Added" subtitle="The newest matching listings first" icon={Sparkles} to="/market" search={{ q: term, sort: "newest" }} seeAllLabel="View All" endLabel="View All New Results"><HomeMarketNew /></HomeSection>
            <HomeSection title="Trending Marketplace" subtitle="Matching promotions and listings members are active on" icon={Flame} accent="highlight"><HomeTrendingMarket /></HomeSection>
            {pbStoreOpen && <HomeSection title="PB Store" subtitle="Official PullBid Live products at fixed prices" icon={GalleryHorizontalEnd}><HomePbHub /></HomeSection>}
            <HomeSection title="PB Bazaar" subtitle="New retail products at fixed prices" icon={ShoppingBag} accent="highlight" to="/bazaar" search={{ q: term }} seeAllLabel="View All" endLabel="View All PB Bazaar Results"><HomeBazaar /></HomeSection>
            <HomeSection title="Public Vault" subtitle="Collections members chose to share" icon={Gem}><HomePublicVault /></HomeSection>
            <HomeSection title="Recently Sold" subtitle="Paid, verified sales. Not available to buy" icon={ShoppingBag}><HomeRecentlySold /></HomeSection>
            <HomeSection title="Community Posts" subtitle="Public posts that mention your search" icon={MessagesSquare} to="/feed" search={{ q: term }} seeAllLabel="View All" endLabel="View All Matching Posts"><HomeSocialPreview /></HomeSection>
            <HomeSection title="Reels" subtitle="Short videos that mention your search" icon={Clapperboard} to="/reels" search={{ q: term }} seeAllLabel="View All" endLabel="View All Matching Reels"><HomeReels limit={10} /></HomeSection>
          </div>
        </SearchTermContext.Provider>
      ) : (
        <div className="mx-auto w-full max-w-7xl px-4 pb-8 lg:px-6">
          {suggested.length > 0 && (
            <section className="mt-6">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold"><Sparkles className="h-4 w-4 text-primary" /> Suggested for you</h2>
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {suggested.slice(0, 6).map((u) => <UserRow key={u.id} u={u} onOpen={openProfile} subtitle={u.mutual_count ? `${u.mutual_count} mutual` : undefined} />)}
              </ul>
            </section>
          )}
          <section className="mt-6">
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold"><Flame className="h-4 w-4 text-orange-500" /> Trending sellers</h2>
            {trending.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">No trending sellers yet</div>
            ) : (
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {trending.map((u) => <UserRow key={u.id} u={u} onOpen={openProfile} subtitle={u.recent_sales ? `${u.recent_sales} sales · ${u.follower_count ?? 0} followers` : `${u.follower_count ?? 0} followers`} />)}
              </ul>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}

function UserRow({ u, onOpen, subtitle }: { u: UserRow; onOpen: (username: string) => void; subtitle?: string }) {
  return (
    <li className="flex items-center gap-3 pb-panel p-2.5 ring-1 ring-border">
      <button onClick={() => onOpen(u.username)} className="flex flex-1 items-center gap-3 text-left">
        <WithActivity userId={u.id}><div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-muted">
          {u.avatar_url ? <StorageImage loading="lazy" decoding="async" src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-xs font-bold text-muted-foreground">{u.username.slice(0,1).toUpperCase()}</div>}
        </div></WithActivity>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-bold">@{u.username}</p>
            <EarlyMemberMark userId={u.id} interactive={false} />
            {u.live_verified && <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-label="Verified" />}
            {u.seller_status === "approved" && <Store className="h-3.5 w-3.5 text-amber-500" aria-label="Seller" />}
          </div>
          {(u.shop_name || u.full_name || subtitle) && (
            <p className="truncate text-[11px] text-muted-foreground">
              {u.shop_name || u.full_name || subtitle}
              {u.shop_name && subtitle ? ` · ${subtitle}` : ""}
            </p>
          )}
        </div>
      </button>
      <FollowButton userId={u.id} />
    </li>
  );
}
