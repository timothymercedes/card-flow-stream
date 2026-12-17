import { StorageImage } from '@/components/StorageMedia';
import { SavedListingAlertSwitch, useListingAlerts } from "@/components/SavedListingAlerts";
import { AccountSyncNote } from "@/components/AccountSyncNote";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bookmark, CalendarClock, FolderHeart, Heart, ImageIcon, Lock, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { SavedDivision, SavedDivisionCount } from "@/components/SavedDivision";
import { TAB_SOURCE } from "@/lib/savedItems";
import { BookmarkButton } from "@/components/BookmarkButton";
import { ListingFavoriteButton } from "@/components/ListingFavoriteButton";
import { SellerBadge } from "@/components/SellerBadge";
import { PageTitle, TimeAgo } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useSavedCollections } from "@/hooks/useSavedCollections";
import { supabase } from "@/integrations/supabase/client";
import { listingAvailability, AVAILABILITY_LABEL, type AvailabilityListing } from "@/lib/listingAvailability";
import { listSavedListings } from "@/lib/listingFavorites.functions";
import { createSavedCollection, isSavedSource, removeSavedCollection, SAVED_SOURCE_LABEL, SAVED_SOURCES, savedItemKey, toggleSavedCollectionItem, type SavedCollection, type SavedSource } from "@/lib/savedCenter";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { SavedCollectionPicker as CollectionPicker } from '@/components/SavedCollectionPicker';

export const Route = createFileRoute("/favorites")({
  validateSearch: (search: Record<string, unknown>): { tab?: SavedSource } => isSavedSource(search.tab) ? { tab: search.tab } : {},
  head: () => ({ meta: [
    { title: "Saved Center — PullBid Live" },
    { name: "description", content: "Keep your saved Marketplace items, upcoming Live shows, searches and private collections together on PullBid Live." },
    { property: "og:title", content: "Saved Center — PullBid Live" },
    { property: "og:description", content: "Return to the items, shows and searches you saved on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: SavedCenterPage,
});

type ListingSnapshot = AvailabilityListing & {
  title: string;
  image_url: string | null;
  price: number | null;
  buy_now_price: number | null;
  current_bid: number | null;
};
type SavedListingEntry = { id: string; sold: boolean; listing: ListingSnapshot | null };
type ShowRow = {
  id: string;
  show_id: string;
  scheduled_shows: { id: string; title: string; scheduled_for: string; seller_username: string; thumbnail_url: string | null; category: string | null } | null;
};
type SearchRow = { id: string; query: string; department: string | null; max_price: number | null; alerts_enabled: boolean; created_at: string };

const UNSUPPORTED: Partial<Record<SavedSource, { to: string; action: string; help: string }>> = {
  hub: { to: "/shop", action: tx("Browse PB Store"), help: tx("Saving PB Store products is not available yet.") },
  bazaar: { to: "/bazaar", action: tx("Browse PB Bazaar"), help: tx("Saving PB Bazaar products is not available yet.") },
  vault: { to: "/vault/discover", action: tx("Discover public Vaults"), help: tx("Saving eligible public Vault items is not available yet.") },
  trade: { to: "/trades", action: tx("Browse PB Trade"), help: tx("Saving eligible trade items is not available yet.") },
  posts: { to: "/feed", action: tx("Open Community"), help: tx("Private Community post bookmarks are not available yet. Likes and reposts remain public engagement, not saved items.") },
  reels: { to: "/reels", action: tx("Watch Reels"), help: tx("Private Reel bookmarks are not available yet.") },
};

function SavedCenterPage() {
  useTxLanguage();
  const { user, loading: authLoading } = useAuth();
  const { tab = "all" } = Route.useSearch();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const loadSaved = useServerFn(listSavedListings);
  const { collections, setCollections, ready: collectionsReady, storageError } = useSavedCollections(user?.id ?? null);

  const listings = useQuery({
    queryKey: ["saved-listings", user?.id, page],
    queryFn: () => loadSaved({ data: { page } }),
    enabled: !!user,
    retry: false,
    refetchInterval: 30_000,
  });
  const shows = useQuery({
    queryKey: ["saved-center-shows", user?.id],
    enabled: !!user,
    retry: false,
    queryFn: async () => {
      const result = await supabase.from("show_bookmarks" as any)
        .select("id,show_id,notify_push,notify_inapp,notify_email,scheduled_shows(id,title,scheduled_for,seller_username,thumbnail_url,category)", { count: "exact" })
        .eq("user_id", user!.id).order("created_at", { ascending: false }).limit(100);
      if (result.error) throw new Error("Saved shows couldn’t load.");
      const cutoff = Date.now() - 3_600_000;
      return { count: result.count ?? 0, rows: ((result.data ?? []) as unknown as ShowRow[]).filter((row) => row.scheduled_shows && Date.parse(row.scheduled_shows.scheduled_for) > cutoff) };
    },
  });
  const searches = useQuery({
    queryKey: ["saved-center-searches", user?.id],
    enabled: !!user,
    retry: false,
    queryFn: async () => {
      const result = await supabase.from("saved_searches")
        .select("id,query,department,max_price,alerts_enabled,created_at", { count: "exact" })
        .eq("user_id", user!.id).order("created_at", { ascending: false }).limit(100);
      if (result.error) throw new Error("Saved searches couldn’t load.");
      return { count: result.count ?? 0, rows: (result.data ?? []) as SearchRow[] };
    },
  });

  function selectTab(next: SavedSource) {
    void navigate({ to: "/favorites", search: next === "all" ? {} : { tab: next } });
  }
  function toggleCollection(collectionId: string, key: string) {
    setCollections((current) => toggleSavedCollectionItem(current, collectionId, key));
  }

  return <AppShell><main className="mx-auto w-full max-w-6xl px-4 py-5 sm:py-7">
    <header className="pb-hero p-4 sm:p-5"><PageTitle icon={Heart} tone="highlight" title={tx("Saved Center")} subtitle={tx("Your saved finds, upcoming shows and searches — with private collections for organizing them.")} /></header>

    {!user && !authLoading ? <section className="pb-panel mt-5 p-8 text-center">
      <Lock className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 text-lg font-bold">{tx("Your Saved Center is private")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{tx("Sign in to see the records saved to your account.")}</p>
      <Button asChild className="mt-5"><Link to="/auth" search={{ returnTo: "/favorites" }}>{tx("Sign In")}</Link></Button>
    </section> : user ? <>
      <nav aria-label={tx("Saved content sources")} className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {SAVED_SOURCES.map((source) => <button key={source} type="button" aria-pressed={tab === source} onClick={() => selectTab(source)}
          className={`min-h-10 shrink-0 rounded-full px-3 text-xs font-bold ${tab === source ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
          {tx(SAVED_SOURCE_LABEL[source])}
        </button>)}
      </nav>

      {tab === "all" && <AllSaved listingsTotal={listings.data?.total} showsTotal={shows.data?.count} searchesTotal={searches.data?.count}
        loading={listings.isPending || shows.isPending || searches.isPending} collections={collections} onSelect={selectTab} />}
      {tab === "marketplace" && <MarketplaceSaved query={listings} page={page} setPage={setPage} collections={collections} collectionsReady={collectionsReady} onToggle={toggleCollection} />}
      {tab === "shows" && <SavedShows query={shows} collections={collections} collectionsReady={collectionsReady} onToggle={toggleCollection} />}
      {tab === "searches" && <SavedSearches query={searches} collections={collections} collectionsReady={collectionsReady} onToggle={toggleCollection} />}
      {tab === "collections" && <CollectionsPanel collections={collections} setCollections={setCollections} ready={collectionsReady} storageError={storageError}
        listings={listings.data?.items ?? []} shows={shows.data?.rows ?? []} searches={searches.data?.rows ?? []} onToggle={toggleCollection} />}
      {UNSUPPORTED[tab] && TAB_SOURCE[tab] && <SavedDivision source={TAB_SOURCE[tab]} label={tx(SAVED_SOURCE_LABEL[tab])} fallback={<UnsupportedSaved source={tab} />} />}
    </> : <p role="status" className="pb-panel mt-5 p-8 text-center text-sm text-muted-foreground">{tx("Opening your Saved Center…")}</p>}
  </main></AppShell>;
}

function AllSaved({ listingsTotal, showsTotal, searchesTotal, loading, collections, onSelect }: {
  listingsTotal?: number; showsTotal?: number; searchesTotal?: number; loading: boolean; collections: SavedCollection[]; onSelect: (source: SavedSource) => void;
}) {
  const available: { source: SavedSource; count?: number; text: string }[] = [
    { source: "marketplace", count: listingsTotal, text: tx("Items you hearted, including eligible sold finds.") },
    { source: "shows", count: showsTotal, text: tx("Upcoming shows and their reminder choices.") },
    { source: "searches", count: searchesTotal, text: tx("Saved Marketplace searches and new-listing alerts.") },
    { source: "collections", count: collections.length, text: tx("Private organization only you can see.") },
  ];
  return <div className="mt-5 space-y-5">
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{available.map((entry) => <button key={entry.source} type="button" onClick={() => onSelect(entry.source)} className="pb-card min-h-36 p-4 text-left transition hover:border-primary/60">
      <p className="text-sm font-bold">{tx(SAVED_SOURCE_LABEL[entry.source])}</p>
      <p className="mt-2 text-2xl font-black text-primary">{loading && entry.source !== "collections" ? "—" : entry.count ?? 0}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{tx(entry.text)}</p>
      <p className="mt-3 text-xs font-bold text-primary">{tx("Open →")}</p>
    </button>)}</section>
    <section className="pb-panel p-4"><h2 className="text-sm font-bold">{tx("More saved content")}</h2><p className="mt-1 text-xs text-muted-foreground">{tx("These source areas are ready for review. Saving is shown only where a real saved record exists.")}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(UNSUPPORTED) as SavedSource[]).map((source) => <button key={source} type="button" onClick={() => onSelect(source)} className="rounded-lg border border-border bg-muted/30 p-3 text-left">
        <p className="text-sm font-semibold">{tx(SAVED_SOURCE_LABEL[source])}</p><p className="mt-1 text-[11px] text-muted-foreground">{TAB_SOURCE[source] ? <SavedDivisionCount source={TAB_SOURCE[source]} /> : null}</p>
      </button>)}</div>
    </section>
    <p className="text-xs text-muted-foreground">{tx("Marketplace saves, show bookmarks and saved searches are saved to your account.")}</p><AccountSyncNote what="Your private collections are" />
  </div>;
}

function QueryState({ pending, failed, retry, children }: { pending: boolean; failed: boolean; retry: () => void; children: React.ReactNode }) {
  if (pending) return <p role="status" className="pb-panel mt-5 p-8 text-center text-sm text-muted-foreground">{tx("Loading your saved content…")}</p>;
  if (failed) return <div role="alert" className="pb-panel mt-5 p-8 text-center"><p className="text-sm font-semibold">{tx("This saved content couldn’t load.")}</p><Button variant="outline" className="mt-4" onClick={retry}>{tx("Retry")}</Button></div>;
  return children;
}

function MarketplaceSaved({ query, page, setPage, collections, collectionsReady, onToggle }: {
  query: { data?: { total: number; items: SavedListingEntry[] }; isPending: boolean; isError: boolean; refetch: () => void };
  page: number; setPage: (page: number) => void; collections: SavedCollection[]; collectionsReady: boolean; onToggle: (id: string, key: string) => void;
}) {
  const items = query.data?.items ?? [];
  const { user } = useAuth();
  const choices = useListingAlerts(user?.id).data;
  const alerts = user && choices ? { userId: user.id, choices } : null;
  return <QueryState pending={query.isPending} failed={query.isError} retry={() => void query.refetch()}><section className="mt-5">
    <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-lg font-bold">{tx("Saved Marketplace items")}</h2><p className="text-xs text-muted-foreground">Bookmarks are private; hearts on a listing are not public reactions.</p></div><span className="text-sm text-muted-foreground">{query.data?.total ?? 0}</span></div>
    {items.length === 0 ? <EmptySaved icon={Heart} title={tx("No saved Marketplace items yet")} text={tx("Use the heart on a Marketplace item to keep it here.")} to="/market" action="Browse Marketplace" />
      : <div className="pb-product-grid">{items.map((item) => <SavedListingCard key={item.id} item={item} collections={collections} ready={collectionsReady} onToggle={onToggle} alerts={alerts} />)}</div>}
    {(query.data?.total ?? 0) > 24 && <div className="mt-6 flex items-center justify-center gap-3"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{tx("Previous")}</Button><span className="text-sm">Page {page}</span><Button variant="outline" disabled={page * 24 >= (query.data?.total ?? 0)} onClick={() => setPage(page + 1)}>{tx("Next")}</Button></div>}
  </section></QueryState>;
}

function SavedListingCard({ item, collections, ready, onToggle, alerts }: { item: SavedListingEntry; collections: SavedCollection[]; ready: boolean; onToggle: (id: string, key: string) => void; alerts: { userId: string; choices: Record<string, boolean> } | null }) {
  const listing = item.listing;
  const key = savedItemKey("marketplace", item.id);
  if (!listing) return <article className="rounded-lg border border-border bg-card p-4"><h2 className="text-sm font-semibold">{tx("Listing unavailable")}</h2><p className="mt-2 text-xs text-muted-foreground">{tx("Private, deleted or restricted content is not shown.")}</p></article>;
  const state = listingAvailability(listing);
  const price = Number(listing.buy_now_price ?? listing.price ?? listing.current_bid ?? 0);
  return <article className="relative min-w-0 overflow-hidden rounded-lg border border-border bg-card">
    <div className="absolute right-2 top-2 z-10"><ListingFavoriteButton listingId={item.id} /></div>
    <Link to="/market/$id" params={{ id: item.id }} className="block"><div className="relative aspect-square bg-muted">
      {listing.image_url ? <StorageImage src={listing.image_url} alt={listing.title} className="h-full w-full object-contain" loading="lazy" /> : <ImageIcon className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-muted-foreground" />}
      {state !== "available" && <span className="absolute bottom-2 left-2 rounded bg-muted px-3 py-1 text-xs font-bold text-foreground">{tx(AVAILABILITY_LABEL[state])}</span>}
    </div><div className="p-3 pb-0"><h2 className="line-clamp-2 min-h-10 break-words text-sm font-semibold">{listing.title}</h2><p className="mt-2 text-sm font-bold text-primary">${price.toFixed(2)}</p>{state !== "available" && <p className="mt-1 text-xs text-muted-foreground">Last listed price · {AVAILABILITY_LABEL[state].toLowerCase()}</p>}</div></Link>
    <div className="px-3 pb-3">{(listing as { seller_id?: string | null }).seller_id && <SellerBadge sellerId={(listing as { seller_id?: string | null }).seller_id!} size="xs" className="mb-2 flex-wrap" />}<CollectionPicker itemKey={key} label={listing.title} collections={collections} ready={ready} onToggle={onToggle} />{alerts && item.id in alerts.choices && <SavedListingAlertSwitch userId={alerts.userId} listingId={item.id} on={alerts.choices[item.id] !== false} />}</div>
  </article>;
}

function SavedShows({ query, collections, collectionsReady, onToggle }: {
  query: { data?: { count: number; rows: ShowRow[] }; isPending: boolean; isError: boolean; refetch: () => void };
  collections: SavedCollection[]; collectionsReady: boolean; onToggle: (id: string, key: string) => void;
}) {
  const rows = query.data?.rows ?? [];
  return <QueryState pending={query.isPending} failed={query.isError} retry={() => void query.refetch()}><section className="mt-5">
    <div className="mb-3"><h2 className="text-lg font-bold">{tx("Upcoming Live shows")}</h2><p className="text-xs text-muted-foreground">{tx("Your existing show bookmarks and reminders, synced to your account.")}</p></div>
    {rows.length === 0 ? <EmptySaved icon={CalendarClock} title={tx("No upcoming saved shows")} text={tx("Bookmark an upcoming show to keep it here and choose reminders.")} to="/shows" action="Browse upcoming shows" />
      : <div className="grid gap-3 md:grid-cols-2">{rows.map((row) => { const show = row.scheduled_shows!; return <article key={row.id} className="pb-card p-3">
        <div className="flex gap-3"><Link to="/shows/$id" params={{ id: show.id }} className="shrink-0">{show.thumbnail_url ? <StorageImage src={show.thumbnail_url} alt="" className="size-20 rounded-lg object-cover" /> : <div className="flex size-20 items-center justify-center rounded-lg bg-muted"><CalendarClock className="size-7 text-muted-foreground" /></div>}</Link>
          <div className="min-w-0 flex-1"><Link to="/shows/$id" params={{ id: show.id }} className="font-semibold hover:text-primary">{show.title}</Link><p className="mt-1 text-xs text-muted-foreground">@{show.seller_username}</p><p className="mt-2 text-xs font-semibold text-primary">{new Date(show.scheduled_for).toLocaleString()}</p></div>
          <BookmarkButton showId={show.id} compact />
        </div><CollectionPicker itemKey={savedItemKey("show", show.id)} label={show.title} collections={collections} ready={collectionsReady} onToggle={onToggle} />
      </article>; })}</div>}
    <Button asChild variant="outline" size="sm" className="mt-4"><Link to="/bookmarks">{tx("Manage show reminder preferences")}</Link></Button>
  </section></QueryState>;
}

function SavedSearches({ query, collections, collectionsReady, onToggle }: {
  query: { data?: { count: number; rows: SearchRow[] }; isPending: boolean; isError: boolean; refetch: () => void };
  collections: SavedCollection[]; collectionsReady: boolean; onToggle: (id: string, key: string) => void;
}) {
  const [rows, setRows] = useState<SearchRow[] | null>(null);
  const actual = rows ?? query.data?.rows ?? [];
  async function toggle(row: SearchRow) {
    const { error } = await supabase.from("saved_searches").update({ alerts_enabled: !row.alerts_enabled }).eq("id", row.id);
    if (error) return toast.error(tx("Alerts couldn’t be changed."));
    setRows(actual.map((item) => item.id === row.id ? { ...item, alerts_enabled: !item.alerts_enabled } : item));
  }
  async function remove(row: SearchRow) {
    const { error } = await supabase.from("saved_searches").delete().eq("id", row.id);
    if (error) return toast.error(tx("The saved search couldn’t be removed."));
    setRows(actual.filter((item) => item.id !== row.id));
  }
  return <QueryState pending={query.isPending} failed={query.isError} retry={() => void query.refetch()}><section className="mt-5">
    <div className="mb-3"><h2 className="text-lg font-bold">{tx("Saved searches")}</h2><p className="text-xs text-muted-foreground">{tx("New-listing alerts are optional and can be changed per search.")}</p></div>
    {actual.length === 0 ? <EmptySaved icon={Search} title={tx("No saved searches yet")} text={tx("Save a Marketplace search to return to it and choose new-listing alerts.")} to="/market" action="Search Marketplace" />
      : <div className="space-y-2">{actual.map((row) => <article key={row.id} className="pb-panel p-3"><div className="flex items-center gap-3">
        <Link to="/market" search={{ ...(row.query ? { q: row.query } : {}), ...(row.department && row.department !== "all" ? { department: row.department } : {}), ...(row.max_price ? { filters: { max_price: String(row.max_price) } } : {}) }} className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{row.query || "All Marketplace items"}</p><p className="mt-1 truncate text-xs capitalize text-muted-foreground">{(row.department || "all departments").replaceAll("_", " ")}{row.max_price ? ` · up to $${row.max_price.toFixed(2)}` : ""}</p></Link>
        <Button variant="outline" size="sm" onClick={() => void toggle(row)} aria-pressed={row.alerts_enabled}>{row.alerts_enabled ? tx("Alerts on") : tx("Alerts off")}</Button>
        <Button variant="ghost" size="icon" onClick={() => void remove(row)} aria-label={`Remove saved search ${row.query || "All Marketplace items"}`}><Trash2 className="size-4" /></Button>
      </div><CollectionPicker itemKey={savedItemKey("search", row.id)} label={row.query || "All Marketplace items"} collections={collections} ready={collectionsReady} onToggle={onToggle} /></article>)}</div>}
  </section></QueryState>;
}

function CollectionsPanel({ collections, setCollections, ready, storageError, listings, shows, searches, onToggle }: {
  collections: SavedCollection[]; setCollections: React.Dispatch<React.SetStateAction<SavedCollection[]>>; ready: boolean; storageError: boolean;
  listings: SavedListingEntry[]; shows: ShowRow[]; searches: SearchRow[]; onToggle: (id: string, key: string) => void;
}) {
  const [name, setName] = useState("");
  function create(event: React.FormEvent) {
    event.preventDefault();
    try {
      setCollections((current) => createSavedCollection(current, name, globalThis.crypto?.randomUUID?.() ?? `collection-${Date.now()}`));
      setName("");
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : tx("The collection couldn’t be created.")); }
  }
  function titleFor(key: string) {
    const [kind, id] = key.split(":");
    if (kind === "marketplace") return listings.find((item) => item.id === id)?.listing?.title ?? tx("Saved Marketplace item");
    if (kind === "show") return shows.find((item) => item.show_id === id)?.scheduled_shows?.title ?? tx("Saved Live show");
    if (kind && kind !== 'search') return tx(SAVED_SOURCE_LABEL[kind === 'post' ? 'posts' : kind === 'reel' ? 'reels' : isSavedSource(kind) ? kind : 'all']);
    return searches.find((item) => item.id === id)?.query || "Saved Marketplace search";
  }
  return <section className="mt-5 space-y-4"><div className="pb-panel p-4"><div className="flex items-start gap-3"><FolderHeart className="mt-1 size-5 text-primary" /><div><h2 className="text-lg font-bold">{tx("Private custom collections")}</h2><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{tx('Organize saved items, shows, posts, Reels and searches.')}</p><AccountSyncNote what="Your collections are" className="mt-1 text-xs text-muted-foreground" /></div></div>
    {storageError && <p role="alert" className="mt-3 rounded-lg bg-destructive/10 p-3 text-xs text-destructive">{tx("This browser couldn’t read or save collections. Check private-browsing or storage settings before relying on them.")}</p>}
    <form onSubmit={create} className="mt-4 flex flex-col gap-2 sm:flex-row"><label className="min-w-0 flex-1"><span className="sr-only">{tx("New collection name")}</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder={tx("Collection name")} className="min-h-11 w-full rounded-lg border border-border bg-input px-3 text-sm" /></label><Button type="submit" disabled={!ready || !name.trim()}><Plus className="mr-1.5 size-4" />{tx("Create collection")}</Button></form>
  </div>
    {collections.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center"><FolderHeart className="mx-auto size-8 text-muted-foreground" /><h3 className="mt-3 font-bold">{tx("No collections yet")}</h3><p className="mt-1 text-sm text-muted-foreground">{tx("Create one above, then use the collection selector beneath a saved item.")}</p></div>
      : <div className="space-y-3">{collections.map((collection) => <article key={collection.id} className="pb-panel p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="font-bold">{collection.name}</h3><p className="mt-1 text-xs text-muted-foreground">{collection.itemKeys.length} saved {collection.itemKeys.length === 1 ? "entry" : "entries"}</p></div><Button variant="ghost" size="sm" onClick={() => setCollections((current) => removeSavedCollection(current, collection.id))}><Trash2 className="mr-1.5 size-4" />{tx("Remove collection")}</Button></div>
        {collection.itemKeys.length > 0 && <ul className="mt-3 divide-y divide-border">{collection.itemKeys.map((key) => <li key={key} className="flex items-center gap-3 py-2"><CollectionItemLink itemKey={key} title={titleFor(key)} /><button type="button" onClick={() => onToggle(collection.id, key)} className="shrink-0 text-xs font-semibold text-primary">{tx("Remove")}</button></li>)}</ul>}
      </article>)}</div>}
  </section>;
}

function CollectionItemLink({ itemKey, title }: { itemKey: string; title: string }) {
  const separator = itemKey.indexOf(":");
  const kind = itemKey.slice(0, separator);
  const id = itemKey.slice(separator + 1);
  if (kind === "marketplace") return <Link to="/market/$id" params={{ id }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  if (kind === "show") return <Link to="/shows/$id" params={{ id }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  if (kind === 'hub') return <Link to="/market/$id" params={{ id }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  if (kind === 'bazaar') return <Link to="/bazaar/products/$id" params={{ id }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  if (kind === 'post') return <Link to="/feed" hash={`post-${id}`} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  if (kind === 'reel') return <Link to="/reels" search={{ reel: id }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  // Resolve the current owner and audience through the existing saved-division read, never stored profile ids.
  if (kind === 'vault' || kind === 'trade') return <Link to="/favorites" search={{ tab: kind }} className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
  return <Link to="/saved-searches" className="min-w-0 flex-1 truncate text-sm hover:text-primary">{title}</Link>;
}

function EmptySaved({ icon: Icon, title, text, to, action }: { icon: typeof Heart; title: string; text: string; to: string; action: string }) {
  return <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center"><Icon className="mx-auto size-8 text-muted-foreground" /><h3 className="mt-3 font-bold">{title}</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{text}</p><Button asChild variant="outline" className="mt-4"><Link to={to as any}>{action}</Link></Button></div>;
}

function UnsupportedSaved({ source }: { source: SavedSource }) {
  const config = UNSUPPORTED[source]!;
  return <section className="mt-5 rounded-xl border border-dashed border-border bg-card/50 p-8 text-center"><Bookmark className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 text-lg font-bold">{tx(SAVED_SOURCE_LABEL[source])}</h2><p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">{config.help} {tx("No button here claims to save content before that support exists.")}</p><Button asChild variant="outline" className="mt-5"><Link to={config.to as any}>{config.action}</Link></Button></section>;
}
