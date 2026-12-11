import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShoppingBag } from "lucide-react";
import { fetchBazaarProducts } from "@/lib/bazaar";
import { guessBazaarDepartment, type BazaarDepartment } from "@/lib/bazaarDepartments";
import { ProductCard, type BazaarProductRow } from "@/components/bazaar/BazaarCards";
import { EmptyPanel, SectionHeading } from "@/components/PageKit";
import { Button } from "@/components/ui/button";

/** A product stays on the shelf unless its own words clearly name another department. */
export function belongsOnShelf(p: { title: string }, dept: BazaarDepartment | undefined, searched: boolean): boolean {
  if (searched || !dept) return true;
  const guess = guessBazaarDepartment(p.title);
  return guess === null || guess === dept;
}

/**
 * PB Bazaar products for the chosen Marketplace category, always shown below the seller listings and
 * clearly apart from them: new retail items from PB Bazaar suppliers at fixed prices.
 */
export function MarketBazaarShelf({ dept, search, label }: { dept?: BazaarDepartment | undefined; search?: string | undefined; label?: string | undefined }) {
  const products = useQuery({
    queryKey: ["market-bazaar-shelf", dept ?? "all", search ?? ""],
    queryFn: () => fetchBazaarProducts(dept, 0, search ? { search } : {}),
    staleTime: 60_000,
  });
  const items = ((products.data?.items ?? []) as unknown as BazaarProductRow[]).filter((p) => belongsOnShelf(p, dept, !!search)).slice(0, 10);
  return (
    <section data-testid="market-bazaar-shelf" aria-label="PB Bazaar" className="mt-8 border-t border-gold/25 pt-6">
      <SectionHeading icon={ShoppingBag} tone="gold" title={<>PB Bazaar{label ? <> · {label}</> : null}</>}
        subtitle="New retail items from PB Bazaar suppliers at fixed prices. Separate from the seller listings above."
        action={<Link to="/bazaar" {...(dept ? { search: { dept } } : {})} className="inline-flex min-h-11 shrink-0 items-center text-sm font-bold text-primary hover:underline">Open PB Bazaar</Link>} />
      {products.isPending ? <EmptyPanel role="status" compact>Loading PB Bazaar…</EmptyPanel>
        : products.isError ? <EmptyPanel role="alert" tone="error" compact title="PB Bazaar couldn't load" actions={<Button variant="outline" size="sm" onClick={() => void products.refetch()}>Try again</Button>} />
        : items.length ? <div className="pb-product-grid">{items.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        : <EmptyPanel icon={ShoppingBag} tone="gold" compact title={search || label ? "No PB Bazaar products match right now" : "No PB Bazaar products available yet"} />}
    </section>
  );
}
