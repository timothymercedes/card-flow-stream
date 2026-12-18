/**
 * PB Bazaar orders and PB Trade exchanges inside the one order list. Each keeps its own records, rules and detail
 * page; this only lists the member's own rows and links to them. A trade is an exchange, never a money sale, so it
 * shows no sale amount and is not counted with sales anywhere.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeftRight, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { listMyTrades } from "@/lib/trades.functions";
import { formatCents } from "@/lib/bazaar";
import { ORDER_STATUS_LABEL } from "@/lib/bazaarCheckout";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const TRADE_STAGE: Record<string, string> = { pending: "Waiting for an answer", countered: "Counteroffer sent", accepted: "Accepted — ship your side", shipped: "On the way", completed: "Completed", declined: "Declined", cancelled: "Cancelled", expired: "Expired" };
type TradeRow = { id: string; status: string; from_user: string; to_user: string; created_at: string; from_shipped_at?: string | null; to_shipped_at?: string | null; from_received_at?: string | null; to_received_at?: string | null; counterpart?: { username?: string | null } | null; items?: { card_name?: string | null }[] };

export function tradeStage(t: TradeRow, userId: string): string {
  if (t.status !== "accepted") return TRADE_STAGE[t.status] ?? t.status;
  const from = t.from_user === userId;
  const sent = !!(from ? t.from_shipped_at : t.to_shipped_at), got = !!(from ? t.from_received_at : t.to_received_at), theirSent = !!(from ? t.to_shipped_at : t.from_shipped_at);
  if (got && sent) return "Waiting for your partner to confirm";
  if (!sent) return "Accepted — ship your side";
  return theirSent ? "Both sides shipped — confirm when yours arrives" : "You shipped — waiting for your partner";
}

export function OtherSourceOrders({ userId, source, role }: { userId: string; source: "bazaar" | "trade"; role: "buyer" | "seller" }) {
  useTxLanguage();
  const listTrades = useServerFn(listMyTrades);
  const bazaar = useQuery({ queryKey: ["unified-bazaar-orders", userId], enabled: source === "bazaar" && role === "buyer", queryFn: async () => {
    const { data, error } = await supabase.from("bazaar_orders").select("id, order_number, status, total_cents, created_at, bazaar_order_items(title, quantity)").eq("buyer_id", userId).order("created_at", { ascending: false }).limit(100);
    if (error) throw error; return data;
  } });
  const trades = useQuery({ queryKey: ["unified-trades", userId], enabled: source === "trade", queryFn: () => listTrades() });

  if (source === "bazaar") {
    if (role === "seller") return <p className="pb-panel p-4 text-sm text-muted-foreground">{tx("PB Bazaar is company retail: its orders are fulfilled by PullBid Live and appear in the Owner's fulfillment dashboard, not in a seller's orders.")}</p>;
    if (bazaar.isLoading) return <p className="p-4 text-sm text-muted-foreground">{tx("Loading…")}</p>;
    if (bazaar.error) return <p role="alert" className="pb-panel p-4 text-sm">{tx("These orders could not be loaded. Please try again.")}</p>;
    if (!bazaar.data?.length) return <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 py-10 text-center text-sm"><Package className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />{tx("No PB Bazaar orders yet")}</div>;
    return (
      <ul data-testid="bazaar-order-list" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {bazaar.data.map((o) => (
          <li key={o.id}>
            <Link to="/bazaar/orders/$id" params={{ id: o.id }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border/60 bg-card p-3 hover:border-primary/60">
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold">{o.bazaar_order_items.map((i) => `${i.title} ×${i.quantity}`).join(", ") || o.order_number}</span>
                <span className="block truncate text-xs text-muted-foreground">{o.order_number} · PB Bazaar · {new Date(o.created_at).toLocaleDateString()} · {tx(ORDER_STATUS_LABEL[o.status] ?? o.status)}</span>
              </span>
              <strong className="shrink-0 tabular-nums text-primary">{formatCents(o.total_cents)}</strong>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  const rows = (trades.data ?? []) as unknown as TradeRow[];
  if (trades.isLoading) return <p className="p-4 text-sm text-muted-foreground">{tx("Loading…")}</p>;
  if (trades.error) return <p role="alert" className="pb-panel p-4 text-sm">{tx("These orders could not be loaded. Please try again.")}</p>;
  if (!rows.length) return <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 py-10 text-center text-sm"><ArrowLeftRight className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />{tx("No trades yet")}</div>;
  return (
    <>
      <p className="mb-2 text-xs text-muted-foreground">{tx("Trades are exchanges, not purchases: each side ships and confirms its own package, and no trade is counted as a sale.")}</p>
      <ul data-testid="trade-order-list" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {rows.map((t) => {
          const partner = t.counterpart?.username;
          const cards = (t.items ?? []).map((i) => i.card_name).filter(Boolean).slice(0, 3).join(", ");
          return (
            <li key={t.id}>
              <Link to="/trades" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border/60 bg-card p-3 hover:border-primary/60">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted"><ArrowLeftRight className="h-5 w-5 text-primary" /></span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{cards || tx("Trade")}{partner ? ` · @${partner}` : ""}</span>
                  <span className="block truncate text-xs text-muted-foreground">PB Trade · {new Date(t.created_at).toLocaleDateString()} · {tx(tradeStage(t, userId))}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
