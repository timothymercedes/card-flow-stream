/**
 * Smart Bundles in the Seller Hub: one buyer's paid, unshipped purchases from this seller that can travel together,
 * whether they came from the Marketplace or from several Live shows. It only organises the work: it buys no label,
 * changes no order and charges nobody.
 */
import { useMemo } from "react";
import { Boxes, Clock } from "lucide-react";
import { buildBundles, type BundleOrder } from "@/lib/smartBundles";
import { PACKAGE_PRESETS, enforcePackage } from "@/lib/smartShipping";
import { tx } from "@/lib/phase2Text";

type Row = BundleOrder & { title?: string | null; order_number?: string | null };
export function SmartBundlesPanel({ orders, isPickup, buyerName, onOpenOrder }: { orders: Row[]; isPickup: (o: Row) => boolean; buyerName: (buyerId: string) => string; onOpenOrder: (orderId: string) => void }) {
  const bundles = useMemo(() => buildBundles(orders, { nowMs: Date.now(), isPickup: (o) => isPickup(o as Row) }).filter((b) => b.orders.length > 1), [orders, isPickup]);
  if (bundles.length === 0) return null;
  return (
    <section data-testid="smart-bundles" aria-labelledby="smart-bundles-title" className="pb-panel mb-3 p-3">
      <h3 id="smart-bundles-title" className="flex items-center gap-1.5 text-sm font-bold text-primary"><Boxes className="h-4 w-4" /> {tx('Smart Bundles')} · {bundles.length}</h3>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{tx("These buyers have several paid purchases from you. Pack each group in one package and create one label.")}</p>
      <ul className="mt-2 grid gap-2 lg:grid-cols-2">
        {bundles.map((b) => {
          const suggested = enforcePackage("envelope", { valueCents: b.valueCents, onlyRawCards: false });
          const late = b.shipBy ? Date.parse(b.shipBy) - Date.now() < 24 * 3_600_000 : false;
          return (
            <li key={b.key} data-testid="smart-bundle" className="rounded-xl border border-border bg-card p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <p className="min-w-0 truncate text-sm font-bold">{buyerName(b.buyerId)}</p>
                <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{tx('{{orders}} orders · {{items}} items', { orders: b.orders.length, items: b.itemCount })}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {[b.sources.marketplace ? tx('{{n}} Marketplace', { n: b.sources.marketplace }) : null, b.sources.live ? (b.sources.shows > 1 ? tx('{{n}} Live ({{shows}} shows)', { n: b.sources.live, shows: b.sources.shows }) : tx('{{n}} Live', { n: b.sources.live })) : null].filter(Boolean).join(" + ")}
                {" · "}{tx('Shipping paid ${{amount}} · Suggested: {{package}} or larger', { amount: (b.shippingPaidCents / 100).toFixed(2), package: PACKAGE_PRESETS[suggested.key].label.toLowerCase() })}
              </p>
              {b.shipBy && <p className={`mt-0.5 flex items-center gap-1 text-[11px] font-semibold ${late ? "text-red-400" : "text-muted-foreground"}`}><Clock className="h-3 w-3" /> {tx('Whole package ships by {{when}}', { when: new Date(b.shipBy).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) })}</p>}
              <ul className="mt-2 space-y-1">
                {b.orders.map((o) => (
                  <li key={o.id}><button type="button" onClick={() => onOpenOrder(o.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-left text-[11px] hover:bg-muted">
                    <span className="min-w-0 truncate">{(o as Row).title || tx("Order")}</span><span className="shrink-0 font-mono text-muted-foreground">{(o as Row).order_number || ""}</span>
                  </button></li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
