/**
 * Owner Finance: shipping money per order, apart from merchandise, commission, earnings, processing fees and tax.
 * Read-only. Money with no postage bought against it is shown as unassigned; this screen assigns nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getShippingFundsFn } from "@/lib/shippingFunds.functions";
import { FUNDS_STATE_LABEL, type FundsLine } from "@/lib/shippingFunds";

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
export function ShippingFundsPanel() {
  const read = useServerFn(getShippingFundsFn);
  const q = useQuery({ queryKey: ["shipping-funds"], queryFn: () => read({ data: { since: null, until: null } }) });
  if (q.isLoading) return <p className="pb-panel p-4 text-sm text-muted-foreground">Loading shipping funds…</p>;
  if (q.isError) return <p role="alert" className="pb-panel p-4 text-sm text-red-400">Shipping funds could not be read. <button type="button" className="underline" onClick={() => q.refetch()}>Try again</button></p>;
  if (!q.data) return null;
  const { totals: t, lines, sellers } = q.data;
  const tiles: [string, string, string][] = [
    ["Buyer-paid shipping", usd(t.buyerPaidCents), "On open, paid orders"], ["Postage bought", usd(t.postageCents), "Labels actually purchased"],
    ["Awaiting fulfillment", usd(t.awaitingCents), "Paid, not shipped yet"], ["Unassigned", usd(t.unassignedCents), "Shipped with no postage bought"],
    ["Overpayments", usd(t.overCents), "Buyer paid more than postage"], ["Underpayments", usd(t.underCents), "Seller shortfalls, under review"],
    ["Seller-funded", usd(t.sellerFundedCents), "Free shipping postage owed by sellers"],
  ];
  const flagged = lines.filter((l: FundsLine) => l.state === "no_postage_purchased" || l.state === "awaiting_fulfillment").slice(0, 50);
  return (
    <section data-testid="shipping-funds" aria-labelledby="shipping-funds-title" className="pb-panel mb-4 p-4">
      <h2 id="shipping-funds-title" className="font-bold text-primary">Shipping funds by order</h2>
      <p className="mt-1 text-xs text-muted-foreground">Worked out from each order's own record. Unassigned money is neither PullBid Live profit nor seller earnings until you decide the policy. This screen changes nothing.</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tiles.map(([label, value, hint]) => <div key={label} className="rounded-xl border border-border bg-card p-2.5"><p className="text-[11px] text-muted-foreground">{label}</p><p className="text-lg font-extrabold tabular-nums">{value}</p><p className="text-[10px] text-muted-foreground">{hint}</p></div>)}
      </div>
      {!q.data.balanced && <p role="alert" className="mt-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-300">These figures do not add up to the shipping buyers paid. Do not rely on them until this is reviewed.</p>}
      {!q.data.complete && <p className="mt-2 text-xs text-amber-300">Only the newest 1,000 orders are included.</p>}
      <p data-testid="shipping-ledger-summary" className="mt-2 rounded-lg border border-border bg-card p-2 text-xs text-muted-foreground">
        <span className="font-bold text-foreground">Permanent shipping ledger</span> (real sales, started {new Date(q.data.ledger.since).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}):{" "}
        {!q.data.ledger.available ? "could not be read." : <>{q.data.ledger.lines} line{q.data.ledger.lines === 1 ? "" : "s"} · unassigned {q.data.ledger.unassignedCents == null ? "—" : usd(q.data.ledger.unassignedCents)}.</>}{" "}
        Orders paid before it started, including PB-001079, are not in it and are unchanged.
      </p>
      {flagged.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="text-[11px] text-muted-foreground"><tr><th className="py-1 pr-2">Order</th><th className="py-1 pr-2">Seller</th><th className="py-1 pr-2">Status</th><th className="py-1 pr-2 text-right">Buyer paid</th><th className="py-1 pr-2 text-right">Postage</th><th className="py-1">What this means</th></tr></thead>
            <tbody>{flagged.map((l: FundsLine) => (
              <tr key={l.orderId} className="border-t border-border/60 align-top"><td className="py-1.5 pr-2 font-mono">{l.orderNumber ?? l.orderId.slice(0, 8)}</td><td className="py-1.5 pr-2">{l.sellerId && sellers[l.sellerId] ? `@${sellers[l.sellerId]}` : "—"}</td><td className="py-1.5 pr-2">{FUNDS_STATE_LABEL[l.state]}</td><td className="py-1.5 pr-2 text-right tabular-nums">{usd(l.buyerPaidCents)}</td><td className="py-1.5 pr-2 text-right tabular-nums">{l.postageCents ? usd(l.postageCents) : "—"}</td><td className="py-1.5 text-muted-foreground">{l.note}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
