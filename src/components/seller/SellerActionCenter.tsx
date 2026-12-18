/**
 * Seller Action Center: what needs the seller now, each with its count and one tap to the place to do it.
 * Counts come from the seller's own orders (already loaded), offers and disputes; unpaid orders are never shown as
 * sales. An unknown count shows a dash, never zero.
 */
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, HandCoins, MapPin, Package, ShieldAlert, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isOverdue, needsFulfillment } from "@/lib/paidSaleNotice";

type OrderRow = { id: string; status?: string | null; payment_status?: string | null; paid_at?: string | null; shipping_due_at?: string | null; tracking_number?: string | null; label_transaction_id?: string | null };
export type ActionTarget = { section: "orders" | "offers" | "shipping"; tab?: "to_ship" | "pickup" | "awaiting" | "failed" };

export function sellerActionCounts(orders: OrderRow[], isPickup: (o: OrderRow) => boolean, pickedUp: (o: OrderRow) => boolean, nowMs: number) {
  const open = orders.filter(needsFulfillment);
  const toShip = open.filter((o) => !isPickup(o));
  return {
    newPaid: toShip.filter((o) => !!o.paid_at && nowMs - new Date(o.paid_at).getTime() < 24 * 3_600_000).length,
    toShip: toShip.length,
    overdue: toShip.filter((o) => isOverdue(o, nowMs)).length,
    pickups: open.filter((o) => isPickup(o) && !pickedUp(o)).length,
    awaitingPayment: orders.filter((o) => (o.payment_status || "awaiting_payment") === "awaiting_payment" && o.status !== "cancelled").length,
  };
}

export function SellerActionCenter({ sellerId, orders, isPickup, pickedUp, onOpen }: { sellerId: string | undefined; orders: OrderRow[]; isPickup: (o: OrderRow) => boolean; pickedUp: (o: OrderRow) => boolean; onOpen: (t: ActionTarget) => void }) {
  const [offers, setOffers] = useState<number | null>(null);
  const [disputes, setDisputes] = useState<number | null>(null);
  useEffect(() => {
    setOffers(null); setDisputes(null);
    if (!sellerId) return;
    let cancelled = false;
    void supabase.from("offers").select("id", { count: "exact", head: true }).eq("seller_id", sellerId).eq("status", "pending").gt("expires_at", new Date().toISOString())
      .then(({ count, error }) => { if (!cancelled) setOffers(error ? null : count ?? 0); }, () => undefined);
    void supabase.from("disputes").select("id", { count: "exact", head: true }).eq("seller_id", sellerId).is("closed_at", null)
      .then(({ count, error }) => { if (!cancelled) setDisputes(error ? null : count ?? 0); }, () => undefined);
    return () => { cancelled = true; };
  }, [sellerId]);
  const c = sellerActionCounts(orders, isPickup, pickedUp, Date.now());
  const tiles: { key: string; label: string; n: number | null; icon: typeof Package; tone: "primary" | "amber" | "red" | "muted"; go?: () => void; href?: string }[] = [
    { key: "new", label: "New paid orders (24h)", n: c.newPaid, icon: Package, tone: "primary", go: () => onOpen({ section: "orders", tab: "to_ship" }) },
    { key: "ship", label: "Orders to ship", n: c.toShip, icon: Truck, tone: "primary", go: () => onOpen({ section: "orders", tab: "to_ship" }) },
    { key: "overdue", label: "Overdue shipments", n: c.overdue, icon: AlertTriangle, tone: "red", go: () => onOpen({ section: "orders", tab: "to_ship" }) },
    { key: "offers", label: "Pending offers", n: offers, icon: HandCoins, tone: "amber", go: () => onOpen({ section: "offers" }) },
    { key: "pickup", label: "Local pickups", n: c.pickups, icon: MapPin, tone: "amber", go: () => onOpen({ section: "orders", tab: "pickup" }) },
    { key: "disputes", label: "Open disputes", n: disputes, icon: ShieldAlert, tone: "red", href: "/disputes" },
    { key: "unpaid", label: "Awaiting buyer payment", n: c.awaitingPayment, icon: Clock, tone: "muted", go: () => onOpen({ section: "orders", tab: "awaiting" }) },
  ];
  const nothing = tiles.filter((t) => t.key !== "unpaid").every((t) => t.n === 0);
  const toneOf = (t: (typeof tiles)[number]) => (!t.n ? "text-muted-foreground" : t.tone === "red" ? "text-red-400" : t.tone === "amber" ? "text-amber-300" : t.tone === "muted" ? "text-foreground" : "text-primary");
  return (
    <section data-testid="seller-action-center" aria-labelledby="action-center-title" className="pb-panel mb-4 p-3 sm:p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="action-center-title" className="text-sm font-bold text-primary">Action Center</h2>
        {nothing && <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> You're all caught up</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tiles.map((t) => {
          const Icon = t.icon;
          const body = <>
            <span className="flex items-center justify-between gap-2"><Icon className={`h-4 w-4 shrink-0 ${toneOf(t)}`} /><span data-testid={`action-${t.key}`} className={`text-xl font-extrabold tabular-nums ${toneOf(t)}`}>{t.n ?? "—"}</span></span>
            <span className="mt-1 block text-left text-[11px] font-semibold leading-tight text-muted-foreground">{t.label}</span>
          </>;
          const cls = `block min-h-16 rounded-xl border p-2.5 text-left transition hover:border-primary/60 ${t.n ? "border-border bg-card" : "border-border/50 bg-card/40"}`;
          return t.href ? <a key={t.key} href={t.href} className={cls}>{body}</a> : <button key={t.key} type="button" onClick={t.go} className={cls}>{body}</button>;
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">An order counts as a sale only once its payment is confirmed. Orders waiting for the buyer's payment are listed separately and earn nothing yet.</p>
    </section>
  );
}
