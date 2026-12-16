import { Star } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";

type Rating = { version: number; count: number; average: number | null; mine: number | null; canRate: boolean };
function read(value: unknown): Rating | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const version = n(r["version"]); if (!version) return null;
  return { version, count: n(r["count"]) ?? 0, average: n(r["average"]), mine: n(r["mine"]), canRate: r["can_rate"] === true };
}

/** Rating of a store's published layout (1–5), separate from seller reviews. Shows only the average and the member's own choice. */
export function StoreLayoutRating({ sellerId, userId, compact = false }: { sellerId: string; userId: string | null; compact?: boolean }) {
  useTxLanguage();
  const client = useQueryClient();
  const key = ["store-layout-rating", sellerId, userId];
  const rating = useQuery({ queryKey: key, staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.rpc("store_layout_rating", { _seller: sellerId });
    if (error) throw new Error("Layout rating unavailable.");
    return read(data);
  } });
  const rate = useMutation({
    mutationFn: async (stars: number) => {
      const { data, error } = await supabase.rpc("rate_store_layout", { _seller: sellerId, _rating: stars });
      if (error) throw new Error(error.message);
      return read(data);
    },
    onSuccess: (next) => { client.setQueryData(key, next); toast.success(tx("Thanks — your layout rating is saved.")); },
    onError: () => toast.error(tx("Your layout rating could not be saved. Please try again.")),
  });
  const r = rating.data;
  if (!r) return null;
  const own = !!userId && userId === sellerId;
  const canRate = r.canRate && !own;
  const shown = r.mine ?? Math.round(r.average ?? 0);
  return (
    <div data-testid="layout-rating" className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ${compact ? "text-xs" : "text-sm"}`}>
      <span className="font-semibold text-muted-foreground">{canRate ? (r.mine ? tx("Your layout rating") : tx("Rate this store layout")) : tx("Store layout")}</span>
      <span role="group" aria-label={tx("Store layout rating")} className="inline-flex items-center">
        {[1, 2, 3, 4, 5].map(stars => canRate ? (
          <button key={stars} type="button" disabled={rate.isPending} aria-pressed={r.mine === stars} aria-label={tx("{{count}} of 5 stars", { count: stars })}
            onClick={() => rate.mutate(stars)} className="inline-flex h-9 w-8 items-center justify-center rounded-md disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <Star className={`h-5 w-5 ${stars <= shown ? "fill-primary text-primary" : "text-muted-foreground"}`} />
          </button>
        ) : <Star key={stars} aria-hidden="true" className={`mx-0.5 h-4 w-4 ${stars <= shown ? "fill-primary text-primary" : "text-muted-foreground"}`} />)}
      </span>
      <span className="text-xs text-muted-foreground" data-testid="layout-rating-summary">
        {r.count > 0 && r.average !== null ? tx("{{average}} from {{count}} ratings", { average: r.average.toFixed(1), count: r.count }) : tx("No layout ratings yet")}
      </span>
    </div>
  );
}
