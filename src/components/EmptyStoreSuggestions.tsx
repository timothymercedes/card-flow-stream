import { StorageImage } from '@/components/StorageMedia';
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { searchMarketplace } from "@/lib/marketplaceSearch";
import { getListingPriceDisplay } from "@/lib/listingDisplay";

/** A few community picks shown to visitors of an empty store so they have somewhere to go next. */
export function EmptyStoreSuggestions({ excludeSellerId, mode = "shop" }: { excludeSellerId?: string; mode?: "shop" | "trade" }) {
  const listings = useQuery({
    queryKey: ["empty-store-suggest-listings", excludeSellerId ?? ""],
    enabled: mode === "shop",
    queryFn: async () => (await searchMarketplace("", "all", {}, 1, 12)).items.filter((l) => l.seller_id !== excludeSellerId).slice(0, 4),
  });
  const trades = useQuery({
    queryKey: ["empty-store-suggest-trades", excludeSellerId ?? ""],
    queryFn: async () => {
      const { data } = await supabase.from("vault_cards").select("id,user_id,name,image_url")
        .eq("visibility", "public").eq("accept_trades", true).eq("is_demo", false)
        .order("created_at", { ascending: false }).limit(12);
      return (data ?? []).filter((c) => c.user_id !== excludeSellerId).slice(0, mode === "trade" ? 4 : 2);
    },
  });
  const items = listings.data ?? [];
  const cards = trades.data ?? [];
  if (!items.length && !cards.length) return null;

  return (
    <section aria-label="Suggested for you" className="mt-4 space-y-3 rounded-xl border border-border bg-card/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">You might also like</h3>
        <span className="text-[10px] text-muted-foreground">From other sellers</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map((l) => {
          const d = getListingPriceDisplay(l as any);
          return (
            <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
              <div className="flex aspect-square items-center justify-center bg-muted">{l.image_url ? <StorageImage src={l.image_url} alt={l.title} loading="lazy" className="h-full w-full object-contain" /> : <Package className="h-6 w-6 text-muted-foreground" />}</div>
              <p className="truncate px-2 pt-1.5 text-xs font-semibold">{l.title}</p>
              <p className="px-2 pb-2 text-[11px] text-primary">{d.label}</p>
            </Link>
          );
        })}
        {cards.map((c) => (
          <Link key={c.id} to="/trades" className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex aspect-square items-center justify-center bg-muted">{c.image_url ? <StorageImage src={c.image_url} alt={c.name} loading="lazy" className="h-full w-full object-contain" /> : <ArrowLeftRight className="h-6 w-6 text-muted-foreground" />}</div>
            <p className="truncate px-2 pt-1.5 text-xs font-semibold">{c.name}</p>
            <p className="px-2 pb-2 text-[11px] text-primary">Open for trade</p>
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 text-xs font-semibold">
        <Link to="/market" className="text-primary">Explore Marketplace →</Link>
        <Link to="/trades" className="text-primary">Browse trades →</Link>
      </div>
    </section>
  );
}
