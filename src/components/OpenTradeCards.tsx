import { StorageImage } from '@/components/StorageMedia';
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SaveItemButton } from "@/components/SaveItemButton";

/** Safe-column, caller-scoped reads: public cards still obey owner privacy and block RLS. */
export function OpenTradeCards({ viewerId }: { viewerId?: string }) {
  const query = useQuery({
    queryKey: ["open-trade-cards", viewerId ?? "guest"],
    queryFn: async () => {
      const { data, error } = await supabase.from("vault_cards")
        .select("id,user_id,name,image_url,condition")
        .eq("visibility", "public").eq("accept_trades", true).eq("is_demo", false)
        .eq("collection_only", false).neq("status", "sold").eq("is_sold", false)
        .order("created_at", { ascending: false }).limit(60);
      if (error) throw new Error("Available trades couldn't load.");
      return data ?? [];
    },
  });

  return (
    <section className="space-y-3" aria-labelledby="open-trades-heading">
      <h2 id="open-trades-heading" className="text-lg font-bold">Open for trade</h2>
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">Loading available trades…</p>}
      {query.error && <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{query.error.message}</p><Button variant="outline" size="sm" onClick={() => query.refetch()}>Retry</Button></div>}
      {query.isSuccess && query.data.length === 0 && <div className="flex flex-col items-center gap-2 border-y border-border py-8 text-center"><ArrowLeftRight className="h-8 w-8 text-primary" /><p className="text-sm text-muted-foreground">No cards open for trade yet.</p></div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {query.data?.map(card => (
          <article key={card.id} className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="relative flex aspect-[3/4] items-center justify-center bg-muted">
              {viewerId && card.user_id !== viewerId && <SaveItemButton rail source="trade" itemId={card.id} className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-background/90 shadow-sm disabled:opacity-60" />}
              {card.image_url ? <StorageImage src={card.image_url} alt={card.name} className="h-full w-full object-contain" loading="lazy" /> : <ArrowLeftRight className="h-8 w-8 text-muted-foreground" />}
            </div>
            <div className="space-y-2 p-3">
              <h3 className="line-clamp-2 break-words text-sm font-semibold">{card.name}</h3>
              {card.condition && <p className="text-xs text-muted-foreground">{card.condition}</p>}
              {card.user_id === viewerId ? <span className="text-xs font-medium text-primary">Your trade card</span> : (
                <Button asChild variant="outline" size="sm" className="w-full">
                  {viewerId ? <Link to="/trades" search={{ to: card.user_id, card: card.id }}>Propose trade</Link> : <Link to="/auth" search={{ returnTo: `/trades?to=${encodeURIComponent(card.user_id)}&card=${encodeURIComponent(card.id)}` }}>Propose trade</Link>}
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}