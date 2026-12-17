import { usePbStoreOpen } from "@/hooks/usePbStoreOpen";
import { StorageImage } from '@/components/StorageMedia';
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { GalleryHorizontalEnd, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { inCategories } from "@/lib/homeHeroLinks";
import { EmptyPanel, SectionHeading } from "@/components/PageKit";
import { Button } from "@/components/ui/button";

export type HubProduct = { id: string; title: string; description: string | null; image_url: string | null; buy_now_price: number | null; price: number | null; quantity: number | null; sold_count: number | null; category: string | null };

/** Words compared without capitals or accents, so "pokemon" finds "Pokémon". */
export const plainWords = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Which PB Store products belong beside the current Marketplace choice. PB Store sells trading cards and related
 * collectibles only, so another department has none; unrelated products are never shown to fill the section.
 */
export function hubMatches(items: HubProduct[], opts: { query?: string; department?: string; categories?: readonly string[] | undefined; typed?: boolean }): HubProduct[] {
  if (opts.typed || (opts.department && opts.department !== "all" && opts.department !== "collectibles")) return [];
  const words = plainWords(opts.query).split(/\s+/).filter(Boolean);
  return items.filter((p) => {
    if (Number(p.buy_now_price ?? p.price ?? 0) <= 0 || (p.quantity ?? 1) <= (p.sold_count ?? 0)) return false;
    if (opts.categories && !inCategories(p, opts.categories)) return false;
    const text = plainWords(`${p.title} ${p.description ?? ""} ${p.category ?? ""}`);
    return words.every((w) => text.includes(w));
  });
}

/** PB Store products for the current Marketplace category or search, in their own section below the seller listings. */
function ActiveMarketHubShelf({ query, department, categories, typed, label }: { query: string; department: string; categories?: readonly string[] | undefined; typed?: boolean; label?: string | undefined }) {
  const products = useQuery({
    queryKey: ["market-hub-shelf"], staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings")
        .select("id,title,description,image_url,buy_now_price,price,quantity,sold_count,category")
        .eq("channel", "pb_store").eq("visibility", "public").eq("is_demo", false)
        .gt("expires_at", new Date().toISOString()).is("closed_at", null).eq("auction_status", "active")
        .order("created_at", { ascending: false }).limit(120);
      if (error) throw error;
      return (data ?? []) as HubProduct[];
    },
  });
  const items = hubMatches(products.data ?? [], { query, department, categories, ...(typed ? { typed } : {}) }).slice(0, 10);
  const narrowed = !!query || !!label;
  return (
    <section data-testid="market-hub-shelf" aria-label="PB Store" className="mt-8 border-t border-primary/25 pt-6">
      <SectionHeading icon={GalleryHorizontalEnd} title={<>PB Store{label ? <> · {label}</> : null}</>}
        subtitle="Official PullBid Live products at fixed prices. Separate from the seller listings above."
        action={<Link to="/shop" className="inline-flex min-h-11 shrink-0 items-center text-sm font-bold text-primary hover:underline">Open PB Store</Link>} />
      {products.isPending ? <EmptyPanel role="status" compact>Loading PB Store…</EmptyPanel>
        : products.isError ? <EmptyPanel role="alert" tone="error" compact title="PB Store couldn't load" actions={<Button variant="outline" size="sm" onClick={() => void products.refetch()}>Try again</Button>} />
        : items.length ? (
          <div className="pb-product-grid">
            {items.map((p) => (
              <Link key={p.id} to="/market/$id" params={{ id: p.id }} className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-card ring-1 ring-border/60 transition hover:ring-primary/50">
                <span className="block aspect-[3/4] bg-muted">
                  {p.image_url ? <StorageImage src={p.image_url} alt={p.title} loading="lazy" className="h-full w-full object-contain" /> : <span className="flex h-full items-center justify-center"><Package className="size-8 text-muted-foreground" /></span>}
                </span>
                <span className="flex flex-1 flex-col gap-1 p-3">
                  <span className="line-clamp-2 text-sm font-semibold">{p.title}</span>
                  <span className="text-sm font-black text-primary">${Number(p.buy_now_price ?? p.price ?? 0).toFixed(2)}</span>
                  <span className="mt-auto text-[11px] text-muted-foreground">In stock · Buy Now</span>
                </span>
              </Link>
            ))}
          </div>
        ) : <EmptyPanel icon={GalleryHorizontalEnd} compact title={narrowed ? "No PB Store products match right now" : "No PB Store products available yet"} />}
    </section>
  );
}

/** The PB Store section of the Marketplace: shown only once the Owner has opened PB Store. */
export function MarketHubShelf(props: Parameters<typeof ActiveMarketHubShelf>[0]) { return usePbStoreOpen() ? <ActiveMarketHubShelf {...props} /> : null; }
