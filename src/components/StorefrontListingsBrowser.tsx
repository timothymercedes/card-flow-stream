import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Package, Search } from "lucide-react";
import { matchesProductSearch } from "@/lib/marketplaceDepartments";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { Button } from "@/components/ui/button";
import { featuredStoreListings, storefrontKindMatches, storefrontPrice } from "@/lib/storefrontPresentation";

type Listing = any;
type Sort = "newest" | "ending_soon" | "price_low" | "price_high";
type Kind = "all" | "buy_now" | "auction" | "offer";

export function StorefrontListingsBrowser({ listings, featuredIds = [] }: { listings: Listing[]; featuredIds?: string[] }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [kind, setKind] = useState<Kind>("all");
  const [condition, setCondition] = useState<string>("all");
  const [category, setCategory] = useState<string>("all");
  const [maxPrice, setMaxPrice] = useState<string>("");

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
    <div className="min-w-0 space-y-5">
      {!q && kind === "all" && category === "all" && condition === "all" && !maxPrice && featuredStoreListings(listings, featuredIds).length > 0 && <section aria-label="Featured products"><h2 className="mb-3 text-lg font-bold">Featured products</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{featuredStoreListings(listings, featuredIds).map(l => <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">{l.image_url && <img src={l.image_url} alt={l.title} className="aspect-square w-full object-cover" />}<span className="block line-clamp-2 p-2 text-xs font-semibold">{l.title}</span><span className="block px-2 pb-2 text-xs text-primary">{getListingPriceDisplay(l).label}</span></Link>)}</div></section>}
      <div className="space-y-2">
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
        <p className="py-12 text-center text-xs text-muted-foreground">{listings.length ? "No items match your filters." : "No active listings right now."}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {filtered.map((l) => {
            const display = getListingPriceDisplay(l);
            return (
              <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card focus-visible:outline-2 focus-visible:outline-ring">
                <div className="aspect-square overflow-hidden bg-muted">
                  {l.image_url ? (
                    <img src={l.image_url} alt={l.title} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><Package className="h-8 w-8 text-muted-foreground" /></div>
                  )}
                </div>
                <div className="p-2">
                  <p className="line-clamp-2 text-sm font-semibold">{l.title}</p>
                  {display.kind === "offer" ? (
                    <span className="mt-1 inline-flex rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">Make Offer</span>
                  ) : (
                    <p className="text-xs text-primary">{display.label}{display.suffix ? ` ${display.suffix}` : ""}</p>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
