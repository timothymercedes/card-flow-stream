import { StorageImage } from '@/components/StorageMedia';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Clock, Eye, Gavel, HandCoins, Heart, LayoutGrid, List, Lock, MapPin, MoreHorizontal, Pause, Pencil, Play, Plus, RefreshCw, Search, Send, Share2, Tag, Trash2, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { MARKET_DEPARTMENTS } from "@/lib/marketplaceDepartments";
import { screenListingFn } from "@/lib/trustSafety.functions";
import { getListingPickupFn } from "@/lib/pickupSelling.functions";
import { getMyListingStatsFn } from "@/lib/myListings.functions";
import type { ListingStats } from "@/lib/myListings.server";
import { listingPhotos, FULFILLMENT_LABEL, type ListingRow } from "@/lib/listingEditor";
import { MY_STATUS_LABEL, MY_STATUS_TABS, SALE_METHOD_LABEL, filterMyListings, hasBids, listingGroup, myActions, myStatus, saleMethods, statusCounts, timeLeft, type MyFilters, type MySort, type MyStatus, type SaleMethod } from "@/lib/myListings";

type Search = { status?: string; q?: string; department?: string; sub?: string; method?: string; fulfillment?: string; sort?: string; view?: string };
const text = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 120) : undefined);

export const Route = createFileRoute("/my-listings")({
  component: MyListings,
  validateSearch: (s: Record<string, unknown>): Search => {
    const out: Search = {};
    for (const k of ["status", "q", "department", "sub", "method", "fulfillment", "sort", "view"] as const) { const v = text(s[k]); if (v) out[k] = v; }
    return out;
  },
  head: () => ({ meta: [{ title: "My Listings — PullBid Live" }, { name: "description", content: "Manage your PullBid Live products and collectible listings." }, { property: "og:title", content: "My Listings — PullBid Live" }, { property: "og:description", content: "Manage your products and collectible listings." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
});

const STATUS_TONE: Record<MyStatus, string> = {
  active: "bg-money-in/15 text-money-in ring-money-in/30", draft: "bg-muted text-muted-foreground ring-border", paused: "bg-muted text-foreground ring-border",
  reserved: "bg-gold/15 text-gold ring-gold/40", sold: "bg-gold text-gold-foreground ring-gold", expired: "bg-destructive/15 text-destructive ring-destructive/30", removed: "bg-muted text-muted-foreground ring-border",
};
const SELECT = "h-10 min-w-0 rounded-lg bg-input px-3 text-sm text-foreground ring-1 ring-border/60 outline-hidden focus-visible:ring-2 focus-visible:ring-gold/60";
const METHOD_ICON: Record<SaleMethod, typeof Tag> = { buy_now: Tag, auction: Gavel, offer: HandCoins, trade: RefreshCw };

function MyListings() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/my-listings" });
  const update = (next: Partial<Search>) => navigate({ search: (prev) => { const merged = { ...prev, ...next }; for (const k of Object.keys(merged) as (keyof Search)[]) if (!merged[k]) delete merged[k]; return merged; }, replace: true });
  const readStats = useServerFn(getMyListingStatsFn), readPickup = useServerFn(getListingPickupFn), screenListing = useServerFn(screenListingFn);
  const [items, setItems] = useState<ListingRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [stats, setStats] = useState<ListingStats | null>(null);
  const [pickup, setPickup] = useState<Record<string, { mode: "pickup" | "both"; areaLabel: string }>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  async function load() {
    if (!user) return;
    const { data, error } = await supabase.from("listings").select("*").eq("seller_id", user.id).order("created_at", { ascending: false }).limit(1000);
    setFailed(!!error);
    if (error) { setItems((prev) => prev ?? []); return; }
    const rows = (data ?? []) as unknown as ListingRow[];
    setItems(rows);
    void readStats().then(setStats).catch(() => setStats(null));
    const ids = rows.slice(0, 200).map((r) => r.id);
    if (ids.length) void readPickup({ data: { listingIds: ids } }).then(setPickup).catch(() => setPickup({}));
  }
  useEffect(() => { setItems(null); void load(); }, [user?.id]);
  useRealtimeTable({ name: `my-listings-${user?.id ?? "none"}`, table: "listings", filter: user ? `seller_id=eq.${user.id}` : undefined, enabled: !!user, debounceMs: 400 }, () => void load());

  const filters: MyFilters = {
    status: ((MY_STATUS_TABS as readonly string[]).includes(search.status ?? "") || search.status === "all" ? search.status : "active") as MyFilters["status"],
    q: search.q ?? "", department: search.department ?? "", sub: search.sub ?? "",
    method: (["buy_now", "auction", "offer", "trade"].includes(search.method ?? "") ? search.method : "") as MyFilters["method"],
    fulfillment: (["shipping", "pickup", "both"].includes(search.fulfillment ?? "") ? search.fulfillment : "") as MyFilters["fulfillment"],
    sort: (["newest", "oldest", "price_desc", "price_asc", "expiring"].includes(search.sort ?? "") ? search.sort : "newest") as MySort,
  };
  const view = search.view === "list" ? "list" : "grid";
  const fulfillmentOf = (id: string): "shipping" | "pickup" | "both" => pickup[id]?.mode ?? "shipping";
  const all = items ?? [];
  const counts = useMemo(() => statusCounts(all, now), [all, now]);
  const shown = useMemo(() => filterMyListings(all, filters, fulfillmentOf, now), [all, JSON.stringify(filters), pickup, now]);
  const groups = useMemo(() => {
    const deps = new Map<string, string>(), subs = new Map<string, string>();
    for (const l of all) { if (myStatus(l, now) === "removed") continue; const g = listingGroup(l); deps.set(g.department, g.departmentLabel); if (g.sub && (!filters.department || g.department === filters.department)) subs.set(g.sub, g.subLabel); }
    return { deps: [...deps], subs: [...subs] };
  }, [all, filters.department, now]);
  const pickupInUse = Object.keys(pickup).length > 0;
  const narrowed = !!(filters.q || filters.department || filters.sub || filters.method || filters.fulfillment);
  const missingCondition = all.filter((l) => ["active", "draft", "paused"].includes(myStatus(l, now)) && !((l.product_details as Record<string, unknown> | null)?.["condition"] || l.condition));

  async function change(l: ListingRow, patch: Record<string, unknown>, done: string) {
    const { error } = await supabase.from("listings").update(patch as never).eq("id", l.id);
    if (error) { toast.error(error.message); return false; }
    toast.success(done); return true;
  }
  const renew = (l: ListingRow) => change(l, { expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), auction_status: "active" }, "Renewed for 30 days");
  const pause = (l: ListingRow) => change(l, { visibility: "private" }, "Listing paused and hidden from buyers");
  const resume = (l: ListingRow) => change(l, { visibility: "public" }, "Listing is public again");
  // Deleting hides the listing and ends it; the record, its photos and its history are kept.
  const remove = (l: ListingRow) => change(l, { expires_at: new Date().toISOString(), auction_status: "cancelled" }, "Listing deleted");
  async function publish(l: ListingRow) {
    try {
      const r = await screenListing({ data: { listingId: l.id } });
      if (r.outcome === "in_review") toast.message("Submitted — it's getting a quick safety review before it goes live."); else toast.success("Listing published");
    } catch (e) { toast.message(e instanceof Error && /already_screened/.test(e.message) ? "This listing is already with the safety review team." : "It could not be published right now. Open it, check the details and try again."); }
  }
  async function share(l: ListingRow) {
    const url = `${window.location.origin}/market/${l.id}`;
    try { if (navigator.share) await navigator.share({ title: l.title, url }); else { await navigator.clipboard.writeText(url); toast.success("Link copied"); } } catch { /* the member closed the share sheet */ }
  }
  async function act(fn: () => Promise<unknown>) { if (working) return; setWorking(true); try { await fn(); await load(); } finally { setWorking(false); } }
  async function bulk(kind: "renew" | "pause" | "remove") {
    const eligible = shown.filter((l) => selected.has(l.id) && myActions(l, now)[kind]);
    if (!eligible.length) return;
    if (kind === "remove" && !window.confirm(`Delete ${eligible.length} listing${eligible.length === 1 ? "" : "s"}?`)) return;
    await act(async () => { for (const l of eligible) await (kind === "renew" ? renew(l) : kind === "pause" ? pause(l) : remove(l)); });
    setSelected(new Set());
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">My Listings</h1>
        <Link to="/auth" search={{ returnTo: "/my-listings" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign In</Link>
      </div>
    </AppShell>
  );

  const selectedHere = shown.filter((l) => selected.has(l.id));
  const can = (kind: "renew" | "pause" | "remove") => selectedHere.filter((l) => myActions(l, now)[kind]).length;

  // A plain render helper (not a component), so cards keep their place when the page re-renders.
  function card(l: ListingRow) {
    const status = myStatus(l, now), actions = myActions(l, now), display = getListingPriceDisplay(l as never), methods = saleMethods(l), g = listingGroup(l);
    const photo = listingPhotos(l)[0] ?? null, st = stats?.byId[l.id];
    const stock = Math.max(1, Number(l.quantity ?? 1)), sold = Math.max(0, Number(l.sold_count ?? 0));
    const condition = String((l.product_details as Record<string, unknown> | null)?.["condition"] ?? l.condition ?? "");
    const ends = l.is_auction && l.auction_ends_at ? l.auction_ends_at : l.expires_at;
    const mode = fulfillmentOf(l.id), locked = hasBids(l);
    const open = actions.view ? { to: "/market/$id" as const, params: { id: l.id } } : actions.edit ? { to: "/listings/$id/edit" as const, params: { id: l.id } } : null;
    const image = photo ? <StorageImage src={photo} alt={l.title} loading="lazy" className="h-full w-full object-contain" /> : <span className="flex h-full w-full items-center justify-center text-muted-foreground"><Tag className="h-8 w-8" aria-hidden="true" /></span>;
    const price = <p className="text-lg font-black text-gold">{display.kind === "offer" ? "Make Offer" : display.kind === "price" ? <>{display.label}{display.suffix && <span className="ml-1 text-xs font-semibold text-muted-foreground">current bid</span>}</> : display.label}</p>;
    const menu = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={`More actions for ${l.title}`} className="shrink-0"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {actions.view && <DropdownMenuItem asChild><Link to="/market/$id" params={{ id: l.id }}><Eye className="h-4 w-4" />View listing</Link></DropdownMenuItem>}
          {actions.share && <DropdownMenuItem onSelect={() => void share(l)}><Share2 className="h-4 w-4" />Share</DropdownMenuItem>}
          {status === "draft" && <DropdownMenuItem asChild><Link to="/market/$id" params={{ id: l.id }}><Eye className="h-4 w-4" />Preview (only you)</Link></DropdownMenuItem>}
          {actions.publish && <DropdownMenuItem onSelect={() => void act(() => publish(l))}><Send className="h-4 w-4" />Publish</DropdownMenuItem>}
          {actions.renew && <DropdownMenuItem onSelect={() => void act(() => renew(l))}><RefreshCw className="h-4 w-4" />Renew 30 days</DropdownMenuItem>}
          {actions.pause && <DropdownMenuItem onSelect={() => void act(() => pause(l))}><Pause className="h-4 w-4" />Pause</DropdownMenuItem>}
          {actions.resume && <DropdownMenuItem onSelect={() => void act(() => resume(l))}><Play className="h-4 w-4" />Resume</DropdownMenuItem>}
          {(status === "sold" || status === "reserved") && <DropdownMenuItem asChild><Link to="/store"><HandCoins className="h-4 w-4" />Offers and sales</Link></DropdownMenuItem>}
          {actions.remove && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => { if (window.confirm(`Delete "${l.title}"?`)) void act(() => remove(l)); }}><Trash2 className="h-4 w-4" />Delete</DropdownMenuItem></>}
          {locked && <p className="px-2 py-1.5 text-[11px] text-muted-foreground"><Lock className="mr-1 inline h-3 w-3" aria-hidden="true" />Has bids: can't be paused or deleted.</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    );
    const chips = (
      <div className="flex flex-wrap gap-1.5">
        {methods.map((m) => { const Icon = METHOD_ICON[m]; return <span key={m} className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold ring-1 ring-border"><Icon className="h-3 w-3 text-gold" aria-hidden="true" />{SALE_METHOD_LABEL[m]}</span>; })}
        <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold ring-1 ring-border">{mode === "shipping" ? <Truck className="h-3 w-3 text-gold" aria-hidden="true" /> : <MapPin className="h-3 w-3 text-gold" aria-hidden="true" />}{FULFILLMENT_LABEL[mode]}</span>
      </div>
    );
    const facts = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{status === "active" ? timeLeft(ends, now) : status === "expired" ? `Ended ${new Date(l.expires_at).toLocaleDateString()}` : MY_STATUS_LABEL[status]}</span>
        <span>{stock > 1 || sold > 0 ? `${Math.max(0, stock - sold)} of ${stock} left` : "Qty 1"}</span>
        {stats?.hearts && <span className="inline-flex items-center gap-1" title="Members who saved this listing"><Heart className="h-3.5 w-3.5" aria-hidden="true" />{st?.hearts ?? 0}<span className="sr-only"> saved</span></span>}
        {stats?.offers && methods.includes("offer") && <span className={`inline-flex items-center gap-1 ${st?.offers ? "font-bold text-gold" : ""}`} title="Offers waiting for your answer"><HandCoins className="h-3.5 w-3.5" aria-hidden="true" />{st?.offers ?? 0} offer{st?.offers === 1 ? "" : "s"}</span>}
        {stats?.bids && l.is_auction && <span className="inline-flex items-center gap-1"><Gavel className="h-3.5 w-3.5" aria-hidden="true" />{st?.bids ?? 0} bid{st?.bids === 1 ? "" : "s"}</span>}
      </div>
    );
    const title = open ? <Link {...open} className="line-clamp-2 text-sm font-bold hover:text-gold sm:text-base">{l.title}</Link> : <p className="line-clamp-2 text-sm font-bold sm:text-base">{l.title}</p>;
    const meta = <p className="truncate text-xs text-muted-foreground">{[g.subLabel || g.departmentLabel, condition].filter(Boolean).join(" · ")}</p>;
    const badge = <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${STATUS_TONE[status]}`}>{MY_STATUS_LABEL[status]}</span>;
    const check = <input type="checkbox" aria-label={`Select ${l.title}`} className="size-5 shrink-0 accent-[var(--gold)]" checked={selected.has(l.id)} onChange={(e) => setSelected((prev) => { const n = new Set(prev); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })} />;
    const primary = actions.edit
      ? <Button asChild size="sm" className="bg-gold font-bold text-gold-foreground hover:bg-gold/90"><Link to="/listings/$id/edit" params={{ id: l.id }}><Pencil className="h-4 w-4" />Edit</Link></Button>
      : actions.view ? <Button asChild size="sm" variant="outline"><Link to="/market/$id" params={{ id: l.id }}><Eye className="h-4 w-4" />View</Link></Button> : null;

    if (view === "list") return (
      <li key={l.id} data-testid="my-listing" className="grid grid-cols-[auto_5.5rem_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 sm:grid-cols-[auto_7rem_minmax(0,1fr)_auto]">
        {check}
        {open ? <Link {...open} className="aspect-square overflow-hidden rounded-xl bg-muted ring-1 ring-border/60">{image}</Link> : <div className="aspect-square overflow-hidden rounded-xl bg-muted ring-1 ring-border/60">{image}</div>}
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-start gap-2"><div className="min-w-0 flex-1">{title}{meta}</div>{badge}</div>
          {price}{chips}{facts}
        </div>
        <div className="col-span-3 flex justify-end gap-2 sm:col-span-1">{primary}{menu}</div>
      </li>
    );
    return (
      <li key={l.id} data-testid="my-listing" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[var(--shadow-card)] transition hover:border-gold/50">
        <div className="relative">
          {open ? <Link {...open} className="block aspect-[4/3] bg-muted">{image}</Link> : <div className="aspect-[4/3] bg-muted">{image}</div>}
          <span className="absolute left-2 top-2 rounded-md bg-background/80 p-1 backdrop-blur">{check}</span>
          <span className="absolute right-2 top-2">{badge}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 p-3 sm:p-4">
          <div className="min-w-0">{title}{meta}</div>
          {price}{chips}{facts}
          <div className="mt-auto flex items-center justify-end gap-2 pt-1">{primary}{menu}</div>
        </div>
      </li>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-4 lg:px-6">
        {/* Header: title, real counts, the two ways to add a listing */}
        <header className="pb-hero mb-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <h1 className="text-2xl font-black sm:text-3xl">My Listings</h1>
              <p className="text-sm text-muted-foreground">Everything you have listed on the Marketplace, in one place.</p>
            </div>
            <Button asChild variant="outline" className="border-gold/50 text-gold hover:bg-gold/10"><Link to="/vault"><Lock className="h-4 w-4" />List from Vault</Link></Button>
            <Button asChild className="bg-gold font-bold text-gold-foreground hover:bg-gold/90"><Link to="/listings/new"><Plus className="h-4 w-4" />New Listing</Link></Button>
          </div>
          <dl data-testid="my-listing-counts" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {([["all", "Total"], ...MY_STATUS_TABS.map((s) => [s, MY_STATUS_LABEL[s]] as const)] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filters.status === key} onClick={() => { void update({ status: key === "active" ? undefined : key }); setSelected(new Set()); }}
                className={`rounded-xl px-3 py-2.5 text-left ring-1 transition ${filters.status === key ? "bg-gold/10 ring-gold" : "bg-background/60 ring-border/60 hover:ring-gold/50"}`}>
                <dt className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
                <dd className={`text-xl font-black ${filters.status === key ? "text-gold" : ""}`}>{items ? counts[key] : "—"}</dd>
              </button>
            ))}
          </dl>
        </header>

        {failed && <p role="alert" className="mb-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">Your listings couldn't be loaded. <Button variant="ghost" size="sm" onClick={() => void load()}>Try again</Button></p>}

        {missingCondition.length > 0 && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
            <p className="min-w-0 flex-1"><b>Condition needed on {missingCondition.length} listing{missingCondition.length === 1 ? "" : "s"}.</b> Buyers see the condition before they buy.</p>
            {missingCondition[0]!.channel !== "pb_store" && <Button asChild size="sm" variant="outline"><Link to="/listings/$id/edit" params={{ id: missingCondition[0]!.id }}>Fix the first one</Link></Button>}
          </div>
        )}

        {/* Search, filters, sort and view */}
        <div className="mb-3 grid gap-2 rounded-2xl border border-border/60 bg-card/60 p-3 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-0 flex-1 basis-56">
              <span className="sr-only">Search my listings</span>
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input aria-label="Search my listings" placeholder="Search by title or category" value={filters.q} onChange={(e) => void update({ q: e.target.value })} className={`${SELECT} w-full pl-9`} />
            </label>
            <select aria-label="Filter by category" className={SELECT} value={filters.department} onChange={(e) => void update({ department: e.target.value, sub: undefined })}>
              <option value="">All categories</option>{groups.deps.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            {filters.department && groups.subs.length > 0 && (
              <select aria-label="Filter by subcategory" className={SELECT} value={filters.sub} onChange={(e) => void update({ sub: e.target.value })}>
                <option value="">All subcategories</option>{groups.subs.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            )}
            <select aria-label="Filter by selling method" className={SELECT} value={filters.method} onChange={(e) => void update({ method: e.target.value })}>
              <option value="">Any selling method</option>{(Object.keys(SALE_METHOD_LABEL) as SaleMethod[]).map((m) => <option key={m} value={m}>{SALE_METHOD_LABEL[m]}</option>)}
            </select>
            {pickupInUse && (
              <select aria-label="Filter by delivery" className={SELECT} value={filters.fulfillment} onChange={(e) => void update({ fulfillment: e.target.value })}>
                <option value="">Any delivery</option>{(["shipping", "pickup", "both"] as const).map((m) => <option key={m} value={m}>{FULFILLMENT_LABEL[m]}</option>)}
              </select>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Sort listings" className={SELECT} value={filters.sort} onChange={(e) => void update({ sort: e.target.value === "newest" ? undefined : e.target.value })}>
              <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="price_desc">Price: high to low</option><option value="price_asc">Price: low to high</option><option value="expiring">Ending soonest</option>
            </select>
            <div role="group" aria-label="View" className="flex rounded-lg ring-1 ring-border/60">
              <button type="button" aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => void update({ view: undefined })} className={`flex size-10 items-center justify-center rounded-l-lg ${view === "grid" ? "bg-gold text-gold-foreground" : "text-muted-foreground"}`}><LayoutGrid className="h-4 w-4" /></button>
              <button type="button" aria-label="List view" aria-pressed={view === "list"} onClick={() => void update({ view: "list" })} className={`flex size-10 items-center justify-center rounded-r-lg ${view === "list" ? "bg-gold text-gold-foreground" : "text-muted-foreground"}`}><List className="h-4 w-4" /></button>
            </div>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <p data-testid="my-listing-shown" className="text-muted-foreground">{items ? `${shown.length} ${shown.length === 1 ? "listing" : "listings"}` : "Loading…"}{filters.status !== "all" ? ` · ${MY_STATUS_LABEL[filters.status as MyStatus]}` : ""}</p>
          {narrowed && <Button variant="ghost" size="sm" onClick={() => void update({ q: undefined, department: undefined, sub: undefined, method: undefined, fulfillment: undefined })}><X className="h-3.5 w-3.5" />Clear filters</Button>}
          {shown.length > 0 && <button type="button" className="ml-auto text-xs font-semibold text-muted-foreground underline underline-offset-2" onClick={() => setSelected(selectedHere.length === shown.length ? new Set() : new Set(shown.map((l) => l.id)))}>{selectedHere.length === shown.length ? "Clear selection" : "Select all"}</button>}
        </div>

        {selectedHere.length > 0 && (
          <div role="region" aria-label="Bulk actions" className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold/50 bg-background/95 p-3 backdrop-blur">
            <p className="min-w-0 flex-1 text-sm font-bold">{selectedHere.length} selected</p>
            <Button size="sm" variant="outline" disabled={working || !can("renew")} onClick={() => void bulk("renew")}><RefreshCw className="h-4 w-4" />Renew ({can("renew")})</Button>
            <Button size="sm" variant="outline" disabled={working || !can("pause")} onClick={() => void bulk("pause")}><Pause className="h-4 w-4" />Pause ({can("pause")})</Button>
            <Button size="sm" variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/10" disabled={working || !can("remove")} onClick={() => void bulk("remove")}><Trash2 className="h-4 w-4" />Delete ({can("remove")})</Button>
            <p className="basis-full text-[11px] text-muted-foreground">Listings with bids, an accepted offer or a sale are left untouched.</p>
          </div>
        )}

        {!items ? (
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4" aria-label="Loading listings">{Array.from({ length: 8 }, (_, i) => <li key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-muted" />)}</ul>
        ) : shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 px-4 py-14 text-center">
            <Tag className="mx-auto mb-2 h-9 w-9 text-gold" aria-hidden="true" />
            <p className="text-base font-bold">{narrowed ? "No listings match these filters" : filters.status === "all" ? "You haven't listed anything yet" : `No ${MY_STATUS_LABEL[filters.status as MyStatus].toLowerCase()} listings`}</p>
            <p className="mt-1 text-sm text-muted-foreground">{narrowed ? "Clear the filters or choose another status." : "Create a listing or list an item from your Vault."}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild className="bg-gold font-bold text-gold-foreground hover:bg-gold/90"><Link to="/listings/new"><Plus className="h-4 w-4" />New Listing</Link></Button>
              <Button asChild variant="outline"><Link to="/vault">List from Vault</Link></Button>
            </div>
          </div>
        ) : view === "list" ? (
          <ul className="space-y-2">{shown.map(card)}</ul>
        ) : (
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">{shown.map(card)}</ul>
        )}
      </div>
    </AppShell>
  );
}
