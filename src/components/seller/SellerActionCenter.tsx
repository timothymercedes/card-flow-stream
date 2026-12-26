/**
 * Needs Your Attention: what the seller has to act on now, most urgent first, each with one tap to the place to do
 * it. Every order is counted once (an overdue shipment is not also counted under "to ship"). Unpaid orders are never
 * shown as sales. An unknown count shows a dash, never zero, and when nothing needs action the panel says so.
 */
import { Link } from "@tanstack/react-router";
import { useRealtimeChannel } from "@/lib/realtime";
import { useEffect, useState } from "react";
import { AlertTriangle, Ban, CheckCircle2, Clock, HandCoins, MapPin, ShieldAlert, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isOverdue, needsFulfillment } from "@/lib/paidSaleNotice";

type OrderRow = { id: string; status?: string | null; payment_status?: string | null; paid_at?: string | null; shipping_due_at?: string | null; tracking_number?: string | null; label_transaction_id?: string | null };
export type ActionTarget = { section: "orders" | "offers" | "shipping" | "overview"; tab?: "to_ship" | "pickup" | "awaiting" | "failed" };

export function sellerActionCounts(orders: OrderRow[], isPickup: (o: OrderRow) => boolean, pickedUp: (o: OrderRow) => boolean, nowMs: number) {
  const open = orders.filter(needsFulfillment);
  const toShip = open.filter((o) => !isPickup(o));
  const overdue = toShip.filter((o) => isOverdue(o, nowMs)).length;
  return {
    newPaid: toShip.filter((o) => !!o.paid_at && nowMs - new Date(o.paid_at).getTime() < 24 * 3_600_000).length,
    /** Every paid order waiting to ship, overdue ones included (the Orders badge). */
    toShip: toShip.length,
    /** Paid orders waiting to ship that are still on time: shown beside "overdue" so no order is counted twice. */
    toShipOnTime: toShip.length - overdue,
    overdue,
    pickups: open.filter((o) => isPickup(o) && !pickedUp(o)).length,
    awaitingPayment: orders.filter((o) => (o.payment_status || "awaiting_payment") === "awaiting_payment" && o.status !== "cancelled").length,
  };
}

export function SellerActionCenter({ sellerId, orders, isPickup, pickedUp, restrictions = 0, onOpen, onCounts }: { sellerId: string | undefined; orders: OrderRow[]; isPickup: (o: OrderRow) => boolean; pickedUp: (o: OrderRow) => boolean; restrictions?: number; onOpen: (t: ActionTarget) => void; onCounts?: (counts: Record<string, number | null | undefined>) => void }) {
  const [revision, setRevision] = useState(0);
  useRealtimeChannel({ name: `seller-attention-offers-${sellerId}`, enabled: !!sellerId }, ch => ch.on("postgres_changes", { event: "*", schema: "public", table: "offers", filter: `seller_id=eq.${sellerId}` }, () => setRevision(r => r + 1)));
  // Disputes are not in the live publication yet; refresh bounded counts without opening a refused channel.
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setRevision(r => r + 1); },30_000); return () => clearInterval(t); }, []);
  // Not yet read is undefined (nothing shown); a read that failed is null (a dash), so loading never looks like a fault.
  const [offers, setOffers] = useState<number | null | undefined>(undefined);
  const [disputes, setDisputes] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!sellerId) { setOffers(undefined); setDisputes(undefined); return; }
    let cancelled = false;
    void supabase.from("offers").select("id", { count: "exact", head: true }).eq("seller_id", sellerId).eq("status", "pending").gt("expires_at", new Date().toISOString())
      .then(({ count, error }) => { if (!cancelled) setOffers(error ? null : count ?? 0); }, () => undefined);
    void supabase.from("disputes").select("id", { count: "exact", head: true }).eq("seller_id", sellerId).is("closed_at", null)
      .then(({ count, error }) => { if (!cancelled) setDisputes(error ? null : count ?? 0); }, () => undefined);
    return () => { cancelled = true; };
  }, [sellerId, revision, orders]);
  const c = sellerActionCounts(orders, isPickup, pickedUp, Date.now());
  useEffect(() => { onCounts?.({ orders: c.toShip + c.pickups, shipping: c.toShip, pickup: c.pickups, offers, disputes }); }, [onCounts, c.toShip, c.pickups, offers, disputes]);
  const all: { key: string; label: string; n: number | null | undefined; icon: typeof Truck; tone: "primary" | "amber" | "red"; go?: () => void; href?: string }[] = [
    { key: "failed", label: "Failed transactions", n: orders.filter(o => o.payment_status === "chargeback" && !["cancelled","canceled","refunded"].includes(o.status ?? "")).length, icon: AlertTriangle, tone: "red", go: () => onOpen({ section: "orders", tab: "failed" }) },
    { key: "overdue", label: "Overdue shipments", n: c.overdue, icon: AlertTriangle, tone: "red", go: () => onOpen({ section: "orders", tab: "to_ship" }) },
    { key: "disputes", label: "Open disputes", n: disputes, icon: ShieldAlert, tone: "red", href: "/disputes" },
    { key: "restrictions", label: "Account restrictions", n: restrictions, icon: Ban, tone: "red", go: () => { const standing = document.getElementById("seller-standing"); if (standing) standing.scrollIntoView({ behavior: "smooth", block: "center" }); else onOpen({ section: "overview" }); } },
    { key: "ship", label: "Paid orders to ship", n: c.toShipOnTime, icon: Truck, tone: "primary", go: () => onOpen({ section: "orders", tab: "to_ship" }) },
    { key: "offers", label: "Pending offers", n: offers, icon: HandCoins, tone: "amber", go: () => onOpen({ section: "offers" }) },
    { key: "pickup", label: "Pickup appointments", n: c.pickups, icon: MapPin, tone: "amber", go: () => onOpen({ section: "orders", tab: "pickup" }) },
  ];
  // A tile is shown when it needs action or when its count could not be read; zeros are left out.
  const tiles = all.filter((t) => t.n === null || (t.n ?? 0) > 0);
  const caughtUp = all.every((t) => t.n === 0);
  const tone = (t: (typeof all)[number]) => (t.n === null ? "text-muted-foreground" : t.tone === "red" ? "text-red-400" : t.tone === "amber" ? "text-amber-300" : "text-primary");
  return (
    <section data-testid="seller-action-center" aria-labelledby="action-center-title" className="pb-panel mb-4 border-primary/40 p-3 sm:p-4">
      <h2 id="action-center-title" className="mb-2 text-sm font-bold text-primary">Needs Your Attention</h2>
      {caughtUp ? (
        <p data-testid="action-caught-up" className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-400"><CheckCircle2 className="h-5 w-5 shrink-0" /> You're all caught up. Nothing needs your action right now.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {tiles.map((t) => {
            const Icon = t.icon;
            const body = <>
              <span className="flex items-center justify-between gap-2"><Icon className={`h-4 w-4 shrink-0 ${tone(t)}`} /><span data-testid={`action-${t.key}`} className={`text-xl font-extrabold tabular-nums ${tone(t)}`}>{t.n ?? "—"}</span></span>
              <span className="mt-1 block text-left text-[11px] font-semibold leading-tight text-muted-foreground">{t.label}</span>
              <span className="mt-2 block text-xs font-semibold text-primary">View Now →</span>
            </>;
            const cls = "block min-h-16 rounded-xl border border-border bg-card p-2.5 text-left transition hover:border-primary/60";
            return t.href ? <Link key={t.key} to="/disputes" className={cls}>{body}</Link> : <button key={t.key} type="button" onClick={t.go} className={cls}>{body}</button>;
          })}
        </div>
      )}
      {c.awaitingPayment > 0 && (
        <button type="button" data-testid="action-unpaid" onClick={() => onOpen({ section: "orders", tab: "awaiting" })} className="mt-2 flex w-full items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-left text-[11px] text-muted-foreground">
          <Clock className="h-3.5 w-3.5 shrink-0" /> {c.awaitingPayment} {c.awaitingPayment === 1 ? "order is" : "orders are"} waiting for the buyer's payment. Not a sale yet — do not ship.
        </button>
      )}
    </section>
  );
}
