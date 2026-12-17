import { AutoLoadMore } from "@/components/AutoLoadMore";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { AppShell } from "@/components/AppShell";
import { ShoppingBag, ShoppingCart, Store, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BAZAAR_DEPARTMENTS, fetchActiveStores, fetchBazaarProducts, type BazaarSort } from "@/lib/bazaar";
import { BAZAAR_PRICE_BANDS, priceBandCents } from "@/lib/shopFilters";
import { ProductCard, StoreCard, type BazaarProductRow, type BazaarStoreRow } from "@/components/bazaar/BazaarCards";
import { BazaarImage } from "@/components/bazaar/BazaarImage";
import { formatCents, lowestPriceCents } from "@/lib/bazaar";
import { DepartmentPhoto } from '@/components/DepartmentPhoto';
import { BAZAAR_DEPT } from '@/components/DepartmentChoiceDialog';
import { SHOPPING_DEPARTMENTS } from '@/lib/categoryShoppingConfig';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

export const Route = createFileRoute("/bazaar/")({
  validateSearch: zodValidator(z.object({ q: z.string().max(200).optional(), dept: z.string().optional(), type: z.enum(["independent", "brand", "pb_owned"]).optional(), sort: z.string().optional(), price: z.string().optional(), stock: z.boolean().optional() })),
  head: () => ({ meta: [
    { title: "PB Bazaar — Multi-Store Retail on PullBid Live" },
    { name: "description", content: "Shop supplier-sourced general merchandise in PB Bazaar, separate from member Marketplace listings and PB Store collectibles." },
    { property: "og:title", content: "PB Bazaar — Shop Verified Stores" },
    { property: "og:description", content: "Supplier-sourced general merchandise with its own stores, products and cart on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: BazaarHome,
});

function BazaarHome() {
  const { dept, type, sort: rawSort, price, stock, q: startTerm } = Route.useSearch();
  const sort: BazaarSort = rawSort === "price_asc" || rawSort === "price_desc" ? rawSort : "newest";
  const band = priceBandCents(price);
  const nav = Route.useNavigate();
  // Arriving from the search results page opens PB Bazaar already searching for the same words.
  const [q, setQ] = useState(startTerm ?? "");
  const [open, setOpen] = useState(!!startTerm);
  const term = q.trim().toLowerCase();
  const searchTerm = useDebouncedValue(term);
  const searchUpdating = term !== searchTerm;
  const stores = useQuery({ queryKey: ["bazaar", "stores"], queryFn: fetchActiveStores });
  const products = useInfiniteQuery({
    queryKey: ["bazaar", "products", dept ?? "", sort, price ?? "", !!stock, searchTerm],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchBazaarProducts(dept, pageParam as number, { sort, ...band, ...(stock ? { inStock: true } : {}), search: searchTerm }),
    getNextPageParam: (last, _all, lastParam) => (last.more ? (lastParam as number) + 1 : undefined),
  });

  const marketKey = dept ? Object.keys(BAZAAR_DEPT).find((k) => BAZAAR_DEPT[k] === dept) : undefined;
  const marketDept = marketKey ? SHOPPING_DEPARTMENTS.find((d) => d.value === marketKey) : undefined;
  const storeList = ((stores.data ?? []) as BazaarStoreRow[]).filter((s) => (!type || s.store_type === type) && (!term || s.name.toLowerCase().includes(term)));
  const loadedProducts = [...new Map((products.data?.pages.flatMap((pg) => pg.items) ?? []).map((p) => [p.id, p])).values()] as unknown as BazaarProductRow[];
  const activeFilters = (price ? 1 : 0) + (stock ? 1 : 0) + (sort !== "newest" ? 1 : 0);
  const productList = searchUpdating ? [] : loadedProducts;
  const pill = (active: boolean) => `shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${active ? "bg-primary text-primary-foreground ring-primary" : "bg-card text-muted-foreground ring-border hover:text-foreground"}`;
  const photoKey: Record<string,string> = {Fashion:'fashion',Footwear:'footwear',Electronics:'electronics',Home:'home',Beauty:'beauty',Tools:'tools',Automotive:'automotive','Sports & Outdoors':'sports_outdoors','Toys & Hobbies':'collectibles',Collectibles:'collectibles'};

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-3 py-4 sm:px-4">
        {marketDept && <nav aria-label="Where to shop" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-semibold">
          <span aria-current="page" className="rounded-md bg-card px-3 py-2 text-center text-foreground shadow-sm">PB Bazaar <span className="hidden text-xs font-normal text-muted-foreground sm:inline">· new, fixed price</span></span>
          <Link to="/marketplace/$department" params={{ department: marketDept.slug }} search={{}} className="rounded-md px-3 py-2 text-center text-muted-foreground hover:text-foreground">Independent Market <span className="hidden text-xs font-normal sm:inline">· sellers &amp; auctions</span></Link>
        </nav>}
        <section className="pb-hero p-4 sm:p-6" style={{ ["--pb-hero-tint" as string]: "var(--gold)", overflow: "visible" }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3 sm:gap-4">
              <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold/12 text-gold ring-1 ring-gold/30 sm:h-14 sm:w-14"><ShoppingBag className="h-6 w-6" /></span>
              <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">New · fixed prices</p>
              <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">PB Bazaar</h1>
              <p className="mt-1 max-w-xl text-sm text-muted-foreground">Supplier-sourced general merchandise — separate from member Marketplace listings and PB Store collectibles.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to="/bazaar/cart"><ShoppingCart />Bazaar cart</Link></Button></div>
          </div>
          <div className="relative mt-4" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
            <label className="flex items-center gap-2 rounded-xl bg-background px-3 py-2 ring-1 ring-border">
              <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") setOpen(false); }} placeholder="Search stores, brands or products…" className="w-full bg-transparent text-sm outline-none" aria-label="Search PB Bazaar" aria-expanded={open && !!term} role="combobox" />
              {q && <Button type="button" variant="ghost" size="icon" aria-label="Clear search" onClick={() => { setQ(""); setOpen(false); }} className="shrink-0 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></Button>}
            </label>
            {open && term && (
              <div role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-96 overflow-y-auto rounded-xl bg-popover p-2 text-popover-foreground shadow-lg ring-1 ring-border">
                {storeList.length > 0 && <p className="px-2 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Stores</p>}
                {storeList.slice(0, 4).map((s) => (
                  <Link key={s.id} to="/bazaar/stores/$slug" params={{ slug: s.slug }} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-accent">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">{s.logo_url ? <BazaarImage src={s.logo_url} alt="" className="h-full w-full object-cover" /> : <Store className="h-4 w-4 text-muted-foreground" />}</span>
                    <span className="truncate text-sm font-semibold">{s.name}</span>
                  </Link>
                ))}
                {productList.length > 0 && <p className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Items</p>}
                {productList.slice(0, 8).map((p) => { const price = lowestPriceCents(p.bazaar_product_variants ?? []); return (
                  <Link key={p.id} to="/bazaar/products/$id" params={{ id: p.id }} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-accent">
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted">{p.images?.[0] ? <BazaarImage src={p.images[0]} alt="" className="h-full w-full object-cover" /> : null}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm">{p.title}</span><span className="block text-[11px] text-muted-foreground">{p.checking ? "Coming soon" : price !== null ? formatCents(price) : ""}{p.department ? ` · ${p.department}` : ""}</span></span>
                  </Link>
                ); })}
                {searchUpdating || products.isPending ? <p role="status" className="px-2 py-3 text-sm text-muted-foreground">Searching products…</p> : products.isError ? <div role="alert" className="px-2 py-3"><p className="text-sm text-muted-foreground">Products could not load.</p><Button variant="outline" onClick={() => products.refetch()}>Retry search</Button></div> : !storeList.length && !productList.length && !products.hasNextPage ? <p className="px-2 py-3 text-sm text-muted-foreground">No stores or items match “{q.trim()}”.</p> : (
                  <Button type="button" variant="ghost" onClick={() => setOpen(false)} className="mt-1 w-full justify-start whitespace-normal text-left text-sm font-semibold text-primary">See all results for “{q.trim()}” ({storeList.length + productList.length}{products.hasNextPage ? "+" : ""})</Button>
                )}
              </div>
            )}
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            <button className={pill(!type)} onClick={() => nav({ search: (p) => ({ ...p, type: undefined }) })}>All stores</button>
            <button className={pill(type === "brand")} onClick={() => nav({ search: (p) => ({ ...p, type: "brand" }) })}>Official brands</button>
            <button className={pill(type === "independent")} onClick={() => nav({ search: (p) => ({ ...p, type: "independent" }) })}>Independent</button>
            <button className={pill(type === "pb_owned")} onClick={() => nav({ search: (p) => ({ ...p, type: "pb_owned" }) })}>Partner Stores</button>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-extrabold">Featured stores</h2>
          {stores.isError ? <div role="alert" className="py-6"><p className="text-sm text-muted-foreground">Stores could not load.</p><Button variant="outline" className="mt-2" onClick={() => stores.refetch()}>Retry stores</Button></div> : stores.isLoading ? <p className="text-sm text-muted-foreground">Loading stores…</p> : storeList.length ? (
            <div className="flex gap-3 overflow-x-auto pb-2">{storeList.map((s) => <StoreCard key={s.id} s={s} />)}</div>
          ) : (
            <div className="pb-panel p-6 text-center ring-1 ring-border">
              <Store className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-2 text-sm font-semibold">Partner stores are coming soon</p>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-lg font-extrabold">Shop by department</h2>
          <div className="flex gap-3 overflow-x-auto py-2">
            <Button variant="outline" className="h-auto min-h-11 w-28 shrink-0 whitespace-normal" onClick={() => nav({ search: (p) => ({ ...p, dept: undefined }) })}>All Bazaar departments</Button>
            {BAZAAR_DEPARTMENTS.map((d) => <Button variant="ghost" aria-pressed={dept === d} key={d} className={`h-auto w-36 shrink-0 flex-col gap-0 overflow-hidden border p-0 text-left ${dept === d ? 'border-primary text-primary' : 'border-border text-foreground'}`} onClick={() => nav({ search: (p) => ({ ...p, dept: d }) })}><DepartmentPhoto value={photoKey[d]} className="aspect-[16/10] w-full"/><span className="block min-h-14 w-full whitespace-normal p-3 text-xs font-semibold">{d}</span></Button>)}
          </div>
        </section>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold">All products{productList.length ? ` (${productList.length}${products.hasNextPage ? "+" : ""})` : ""}</h2>
            <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">Sort by
              <select aria-label="Sort products" value={sort} onChange={(e) => nav({ search: (p) => ({ ...p, sort: e.target.value === "newest" ? undefined : e.target.value }) })} className="rounded-lg bg-card px-2 py-1.5 text-sm text-foreground ring-1 ring-border">
                <option value="newest">Newest arrivals</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </label>
          </div>
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Price and availability filters">
            {BAZAAR_PRICE_BANDS.map((b) => <button key={b.value} type="button" aria-pressed={price === b.value} className={pill(price === b.value)} onClick={() => nav({ search: (p) => ({ ...p, price: price === b.value ? undefined : b.value }) })}>{b.label}</button>)}
            <button type="button" aria-pressed={!!stock} className={pill(!!stock)} onClick={() => nav({ search: (p) => ({ ...p, stock: stock ? undefined : true }) })}>In stock only</button>
            {activeFilters > 0 && <button type="button" className="shrink-0 px-2 text-xs font-semibold text-primary" onClick={() => nav({ search: (p) => ({ ...p, sort: undefined, price: undefined, stock: undefined }) })}>Clear filters ({activeFilters})</button>}
          </div>
          {searchUpdating ? <p role="status" className="text-sm text-muted-foreground">Searching products…</p> : products.isError ? <div role="alert" className="py-6"><p className="text-sm text-muted-foreground">Products could not load.</p><Button variant="outline" className="mt-2" onClick={() => products.refetch()}>Retry products</Button></div> : products.isPending ? <p className="text-sm text-muted-foreground">Loading products…</p> : productList.length ? (
            <>
              <div className="pb-product-grid">{productList.map((p) => <ProductCard key={p.id} p={p} />)}</div>
              <AutoLoadMore hasMore={!!products.hasNextPage} loading={products.isFetchingNextPage} onLoad={() => products.fetchNextPage()} label="Loading more products…" />
            </>
          ) : products.hasNextPage ? (
            <div className="pb-panel p-6 text-center ring-1 ring-border"><p className="text-sm text-muted-foreground">No matches in this batch.</p><AutoLoadMore hasMore={!!products.hasNextPage} loading={products.isFetchingNextPage} onLoad={() => products.fetchNextPage()} label="Searching more products…" /></div>
          ) : term ? (
            <div className="pb-panel p-6 text-center ring-1 ring-border"><p className="text-sm font-semibold">No products match “{q.trim()}”.</p><Button variant="outline" className="mt-3" onClick={() => { setQ(""); setOpen(false); }}>Clear search</Button></div>
          ) : activeFilters > 0 ? (
            <div className="pb-panel p-6 text-center ring-1 ring-border"><p className="text-sm font-semibold">No products match these filters.</p><Button variant="outline" className="mt-3" onClick={() => nav({ search: (p) => ({ ...p, sort: undefined, price: undefined, stock: undefined }) })}>Clear filters</Button></div>
          ) : dept ? (
            <div className="pb-panel p-6 text-center ring-1 ring-border">
              <p className="text-sm font-semibold">No {dept} items are published yet.</p>
              <p className="mt-1 text-sm text-muted-foreground">Try another department, or browse everything in PB Bazaar.</p>
              <Button variant="outline" className="mt-3" onClick={() => nav({ search: (p) => ({ ...p, dept: undefined }) })}>Show all Bazaar items</Button>
            </div>
          ) : <p className="pb-panel p-6 text-center text-sm text-muted-foreground ring-1 ring-border">No products published yet.</p>}
        </section>
      </div>
    </AppShell>
  );
}

