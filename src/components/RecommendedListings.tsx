import { useEffect, useState } from "react";
import { CategoryListingCard } from "@/components/CategoryListingCard";
import { searchMarketplace } from "@/lib/marketplaceSearch";
import { pickRecommendations } from "@/lib/shoppingHelpers";

/** "You may also like" row on a product page: other public items from the same department. */
export function RecommendedListings({ department, excludeId }: { department?: string | null; excludeId: string }) {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    setItems([]);
    searchMarketplace("", department || "all", {}, 1, 16)
      .then((r) => { if (live) setItems(pickRecommendations(r.items as any[], excludeId, 8)); })
      .catch(() => { /* recommendations are optional; the page works without them */ });
    return () => { live = false; };
  }, [department, excludeId]);
  if (items.length === 0) return null;
  return (
    <section className="mt-6" aria-label="You may also like">
      <h2 className="mb-3 text-base font-bold">You may also like</h2>
      <div className="flex snap-x gap-3 overflow-x-auto pb-2">
        {items.map((l) => (
          <div key={l.id} className="w-40 shrink-0 snap-start sm:w-48"><CategoryListingCard listing={l} /></div>
        ))}
      </div>
    </section>
  );
}
