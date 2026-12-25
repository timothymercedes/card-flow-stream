import { useRealtimeTable } from '@/hooks/useRealtimeTable';
import { readManagementRows } from '@/lib/managementLists';
/**
 * PB Bazaar orders and PB Trade exchanges as entries of My Purchases & Orders. Each keeps its own records, rules,
 * supplier fulfillment and detail page; this only reads the signed-in member's own rows (the database also allows
 * staff to read every PB Bazaar order, so the buyer filter here is what keeps the list personal) and links to the
 * page where the order's own actions live. Nothing here writes, pays, ships or notifies.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeftRight, ChevronRight, Package, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { listMyTrades } from "@/lib/trades.functions";
import { formatCents } from "@/lib/bazaar";
import { ORDER_STATUS_LABEL } from "@/lib/bazaarCheckout";
import { tradeStage } from "@/components/OtherSourceOrders";
import { bazaarPaid, bazaarRefundedCents, bazaarShipment, bazaarTab, isTestPurchase, tradeTab, type BazaarPurchaseRow, type Purchase } from "@/lib/unifiedOrders";
import { tx } from "@/lib/phase2Text";

export type TradePurchaseRow = { id: string; status: string; from_user: string; to_user: string; created_at: string; completed_at?: string | null;
  from_shipped_at?: string | null; to_shipped_at?: string | null; from_received_at?: string | null; to_received_at?: string | null;
  from_carrier?: string | null; from_tracking?: string | null; to_carrier?: string | null; to_tracking?: string | null;
  counterpart?: { username?: string | null } | null; items?: { card_name?: string | null }[] };
export type OtherPurchase = Extract<Purchase<never, BazaarPurchaseRow, TradePurchaseRow>, { kind: "bazaar" | "trade" }>;

const BAZAAR_COLUMNS = "id, order_number, status, environment, total_cents, created_at, paid_at, bazaar_order_items(title, quantity, image_url), bazaar_order_shipments(carrier, tracking_number, shipped_at, delivered_at), bazaar_order_refunds(state, amount_cents), bazaar_stores(name)";

/** The member's own PB Bazaar orders and trades, re-read every minute and whenever the page is opened again. */
export function useOtherPurchases(userId: string | undefined) {
  const listTrades = useServerFn(listMyTrades);
  const bazaar = useQuery({ queryKey: ["purchases-bazaar", userId], enabled: !!userId, refetchInterval: 60_000, queryFn: async () => {
    const { data, error } = await readManagementRows((from,to) => supabase.from("bazaar_orders").select(BAZAAR_COLUMNS, { count: "exact" }).eq("buyer_id", userId!).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to));
    if (error) throw error;
    return (data ?? []) as unknown as BazaarPurchaseRow[];
  } });
  const trades = useQuery({ queryKey: ["purchases-trades", userId], enabled: !!userId, refetchInterval: 60_000, queryFn: async () => (await listTrades()) as unknown as TradePurchaseRow[] });
  // These retail tables are not published for live updates yet. Keep the existing minute refresh;
  // subscribing would be refused and cannot make these records real-time without the Owner's DB release.
  useRealtimeTable({ name: `purchase-trades-from-${userId}`, table: 'trades', filter: `from_user=eq.${userId}`, enabled: !!userId }, () => { void trades.refetch(); });
  useRealtimeTable({ name: `purchase-trades-to-${userId}`, table: 'trades', filter: `to_user=eq.${userId}`, enabled: !!userId }, () => { void trades.refetch(); });
  const entries: OtherPurchase[] = [
    ...(bazaar.data ?? []).map((o): OtherPurchase => ({ kind: "bazaar", key: `bazaar:${o.id}`, division: "bazaar", at: o.paid_at ?? o.created_at, amount: o.total_cents / 100, bazaar: o, tab: bazaarTab(o),
      search: [o.order_number, bazaarShipment(o)?.tracking_number ?? "", o.bazaar_stores?.name ?? "", ...o.bazaar_order_items.map((i) => i.title)] })),
    ...(trades.data ?? []).map((t): OtherPurchase => ({ kind: "trade", key: `trade:${t.id}`, division: "trade", at: t.created_at, amount: 0, trade: t, tab: tradeTab(t.status),
      search: [t.id, t.counterpart?.username ?? "", t.from_tracking ?? "", t.to_tracking ?? "", ...(t.items ?? []).map((i) => i.card_name ?? "")] })),
  ];
  return { entries, loading: bazaar.isLoading || trades.isLoading, bazaarFailed: !!bazaar.error, tradesFailed: !!trades.error };
}

const chip = "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold";
const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : null);

export function OtherPurchaseCard({ p, userId }: { p: OtherPurchase; userId: string }) {
  if (p.kind === "bazaar") {
    const o = p.bazaar, first = o.bazaar_order_items[0], ship = bazaarShipment(o), refunded = bazaarRefundedCents(o), paid = bazaarPaid(o.status);
    const title = o.bazaar_order_items.map((i) => (i.quantity > 1 ? `${i.title} ×${i.quantity}` : i.title)).join(", ") || o.order_number;
    return (
      <div data-testid="purchase-card-bazaar" className="rounded-xl border border-border/60 bg-card p-3 shadow-[var(--shadow-card)]">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
          {first?.image_url ? <img src={first.image_url} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-lg bg-muted object-cover sm:h-24 sm:w-24" /> : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-muted sm:h-24 sm:w-24"><Package className="h-7 w-7 text-muted-foreground" /></span>}
          <div className="min-w-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p className="truncate text-sm font-bold">{title}</p>
              <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary" title={tx("Order number — share this with support")}>{o.order_number}</span>
            </div>
            <p className="truncate text-[11px] text-muted-foreground">{tx("Sold by")} {o.bazaar_stores?.name || "PB Bazaar"}</p>
            <p className="text-xs"><span className="font-semibold text-primary">{formatCents(o.total_cents)}</span>{day(p.at) && <span className="ml-2 text-muted-foreground">{o.paid_at ? tx("Purchased") : tx("Ordered")} {day(p.at)}</span>}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <span className={`${chip} bg-sky-500/15 text-sky-400`}>PB Bazaar</span>
              {isTestPurchase(o) && <span data-testid="test-order-badge" className={`${chip} bg-amber-500/15 text-amber-400`} title={tx("Paid with a test card. No real money was charged and nothing will be shipped.")}>{tx("Test order")}</span>}
              <span className={`${chip} ${paid ? "bg-primary/15 text-primary" : "bg-amber-500/15 text-amber-400"}`}>{refunded >= o.total_cents && refunded > 0 ? tx("Refunded") : refunded > 0 ? `${tx("Partly refunded")} ${formatCents(refunded)}` : paid ? tx("Paid") : o.status === "payment_failed" ? tx("Payment failed") : o.status === "expired" ? tx("Checkout expired") : tx("Awaiting Payment")}</span>
              <span className={`${chip} bg-muted text-muted-foreground`}>{tx(ORDER_STATUS_LABEL[o.status] ?? o.status)}</span>
            </div>
            {ship?.tracking_number && <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted-foreground"><Truck className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{[ship.carrier, ship.tracking_number].filter(Boolean).join(" · ")}</span></p>}
            <Link to="/bazaar/orders/$id" params={{ id: o.id }} className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg bg-muted px-3 text-xs font-bold text-foreground hover:bg-muted/70">{tx("View order")}<ChevronRight className="h-3.5 w-3.5" /></Link>
          </div>
        </div>
      </div>
    );
  }
  const t = p.trade, mine = t.from_user === userId;
  const cards = (t.items ?? []).map((i) => i.card_name).filter(Boolean).slice(0, 3).join(", ");
  const tracking = [mine ? t.from_carrier : t.to_carrier, mine ? t.from_tracking : t.to_tracking].filter(Boolean).join(" · ");
  return (
    <div data-testid="purchase-card-trade" className="rounded-xl border border-border/60 bg-card p-3 shadow-[var(--shadow-card)]">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
        <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-muted sm:h-24 sm:w-24"><ArrowLeftRight className="h-7 w-7 text-primary" /></span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{cards || tx("Trade")}</p>
          {t.counterpart?.username && <p className="truncate text-[11px] text-muted-foreground">{tx("Trade with")} @{t.counterpart.username}</p>}
          <p className="text-xs text-muted-foreground">{day(t.created_at)}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className={`${chip} bg-violet-500/15 text-violet-400`}>PB Trade</span>
            <span className={`${chip} bg-muted text-muted-foreground`} title={tx("Trades are exchanges, not purchases: each side ships and confirms its own package, and no trade is counted as a sale.")}>{tx("Exchange — no payment")}</span>
            <span className={`${chip} bg-muted text-muted-foreground`}>{tx(tradeStage(t, userId))}</span>
          </div>
          {tracking && <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted-foreground"><Truck className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{tx("Your package")}: {tracking}</span></p>}
          <Link to="/trades" className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg bg-muted px-3 text-xs font-bold text-foreground hover:bg-muted/70">{tx("Open trade")}<ChevronRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </div>
  );
}
