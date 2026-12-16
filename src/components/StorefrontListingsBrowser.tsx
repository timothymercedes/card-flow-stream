import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useMemo, useState } from "react";
import { AutoLoadMore } from "@/components/AutoLoadMore";
import { Link } from "@tanstack/react-router";
import { Package, Search } from "lucide-react";
import { matchesProductSearch } from "@/lib/marketplaceDepartments";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { Button } from "@/components/ui/button";
import { EmptyStoreSuggestions } from "@/components/EmptyStoreSuggestions";
import { featuredStoreListings, storefrontKindMatches, storefrontPrice } from "@/lib/storefrontPresentation";

type Listing = any;
type Sort = "newest" | "ending_soon" | "price_low" | "price_high";
type Kind = "all" | "buy_now" | "auction" | "offer";

const STORE_BATCH = 24;

export function StorefrontListingsBrowser({ listings, featuredIds = [], sellerId, isOwner = false }: { listings: Listing[]; featuredIds?: string[]; sellerId?: string; isOwner?: boolean }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [kind, setKind] = useState<Kind>("all");
  const [condition, setCondition] = useState<string>("all");
  const [category, setCategory] = useState<string>("all");
  const [maxPrice, setMaxPrice] = useState<string>("");
  // Draw the shop a batch at a time; more arrive by themselves as the shopper scrolls.
  const [shown, setShown] = useState(STORE_BATCH);
  useEffect(() => { setShown(STORE_BATCH); }, [q, sort, kind, condition, category, maxPrice]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    listings.forEach((l) => l.category && set.add(String(l.category)));
    return Array.from(set).sort();
  }, [listings]);

  const conditions = useMemo(() => {
    const set = new Set<string>();
    listings.forEach((l) => (l.product_details?.condition || l.condition) && set.add(String(l.product_details?.condition || l.condition)));
    return Array.from(set).sort();
  }, [listings]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const maxP = maxPrice ? Number(maxPrice) : null;
    let out = listings.filter((l) => {
      if (!storefrontKindMatches(l, kind)) return false;
      if (condition !== "all" && (l.product_details?.condition || l.condition) !== condition) return false;
      if (category !== "all" && l.category !== category) return false;
      if (maxP != null && !Number.isNaN(maxP)) {
        const p = storefrontPrice(l);
        if (p > maxP) return false;
      }
      if (ql) {
        if (!matchesProductSearch(l,ql)) return false;
      }
      return true;
    });
    out = [...out].sort((a, b) => {
      if (sort === "ending_soon") {
        const ax = a.auction_ends_at ? new Date(a.auction_ends_at).getTime() : Number.POSITIVE_INFINITY;
        const bx = b.auction_ends_at ? new Date(b.auction_ends_at).getTime() : Number.POSITIVE_INFINITY;
        return ax - bx;
      }
      if (sort === "price_low" || sort === "price_high") {
        const ap = storefrontPrice(a);
        const bp = storefrontPrice(b);
        return sort === "price_low" ? ap - bp : bp - ap;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return out;
  }, [listings, q, sort, kind, condition, category, maxPrice]);

  const kinds: { id: Kind; label: string }[] = [
    { id: "all", label: "All" },
    { id: "buy_now", label: "Buy Now" },
    { id: "auction", label: "Auctions" },
    { id: "offer", label: "Make Offer" },
  ];

  return (
    <div className="store-inventory min-w-0 space-y-5">
      {!q && kind === "all" && category === "all" && condition === "all" && !maxPrice && featuredStoreListings(listings, featuredIds).length > 0 && <section className="store-featured" aria-label="Featured products"><div className="store-collection-heading"><div><span className="store-eyebrow">SELECTED BY THE SELLER</span><h2>In the spotlight.</h2></div></div><div className="store-featured-rail">{featuredStoreListings(listings, featuredIds).map(l => <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="store-product min-w-0 overflow-hidden rounded-lg border border-border bg-card">{l.image_url && <StorageImage src={l.image_url} alt={l.title} className="aspect-square w-full object-contain" />}<span className="block line-clamp-2 p-3 text-sm font-semibold">{l.title}</span><span className="block px-3 pb-3 text-sm font-semibold text-primary">{getListingPriceDisplay(l).label}</span></Link>)}</div></section>}
      <div className="store-collection-heading"><div><span className="store-eyebrow">THE COLLECTION</span><h2>Find your next favorite.</h2></div><span className="text-sm text-muted-foreground">{listings.length} items</span></div>
      <div className="store-discovery space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            aria-label="Search this storefront"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search this storefront…"
            className="min-h-11 w-full rounded-lg bg-input pl-7 pr-3 py-2 text-base sm:text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {kinds.map((k) => (
            <Button
              variant={kind === k.id ? "default" : "secondary"}
              aria-pressed={kind === k.id}
              key={k.id}
              onClick={() => setKind(k.id)}
              className="min-h-11 px-3 text-xs font-bold"
            >
              {k.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm sm:flex sm:flex-wrap [&_select]:min-h-11 [&_select]:min-w-0 [&_select]:max-w-full [&_input]:min-h-11">
          <select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-md bg-muted px-2 py-1">
            <option value="newest">Newest</option>
            <option value="ending_soon">Ending soon</option>
            <option value="price_low">Price ↑</option>
            <option value="price_high">Price ↓</option>
          </select>
          {categories.length > 0 && (
            <select aria-label="Listing category" value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-md bg-muted px-2 py-1">
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          {conditions.length > 0 && (
            <select aria-label="Listing condition" value={condition} onChange={(e) => setCondition(e.target.value)} className="rounded-md bg-muted px-2 py-1">
              <option value="all">All conditions</option>
              {conditions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <input
            aria-label="Maximum price"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value.replace(/[^0-9.]/g, ""))}
            placeholder="Max $"
            inputMode="decimal"
            className="w-full min-w-0 rounded-md bg-muted px-2 py-1 sm:w-28"
          />
        </div>
        <p className="text-[10px] text-muted-foreground">{filtered.length} of {listings.length}</p>
      </div>

      {filtered.length === 0 ? (
        <>
        <div className="store-empty"><Package /><h2>{listings.length ? "A different search, a new find." : "The collection is taking shape."}</h2><p>{listings.length ? "No items match your filters." : "No active listings right now."}</p>{listings.length > 0 && <Button variant="outline" onClick={() => { setQ(""); setKind("all"); setCondition("all"); setCategory("all"); setMaxPrice(""); }}>Clear filters</Button>}</div>
        {listings.length === 0 && !isOwner && <EmptyStoreSuggestions excludeSellerId={sellerId} />}
        </>
      ) : (
        <div className="pb-product-grid">
          {filtered.slice(0, shown).map((l) => {
            const display = getListingPriceDisplay(l);
            return (
              <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="store-product flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-(--shadow-card) focus-visible:outline-2 focus-visible:outline-ring">
                <div className="aspect-square overflow-hidden bg-muted">
                  {l.image_url ? (
                    <StorageImage src={l.image_url} alt={l.title} loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><Package className="h-8 w-8 text-muted-foreground" /></div>
                  )}
                </div>
                <div className="store-product-info flex-1 p-3">
                  <p className="line-clamp-2 text-sm font-semibold">{l.title}</p>
                  {display.kind === "offer" ? (
                    <span className="mt-1 inline-flex rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">Make Offer</span>
                  ) : (
                    <p className="text-base font-black text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>
                  )}
                  {(l.product_details?.condition || l.condition) && <p className="text-[11px] text-muted-foreground">{String(l.product_details?.condition || l.condition)}</p>}
                  <span className="mt-auto flex min-h-10 items-center justify-center rounded-xl border border-primary/50 text-xs font-bold text-primary">{display.kind === "offer" ? "Make Offer" : storefrontKindMatches(l, "auction") ? "View Auction" : "View & Buy"}</span>
                </div>
              </Link>
            );
          })}
          <AutoLoadMore className="col-span-full" hasMore={filtered.length > shown} loading={false} onLoad={() => setShown((n) => n + STORE_BATCH)} />
        </div>
      )}
    </div>
  );
}
