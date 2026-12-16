import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { lookupOrders } from "@/lib/orderLookup.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Opens with a search already run when the Management search (or a link) names an order. */
export function OrderLookup({ initial }: { initial?: string } = {}) {
  const [q, setQ] = useState(initial ?? "");
  const run = useServerFn(lookupOrders);
  const m = useMutation({ mutationFn: (term: string) => run({ data: { q: term } }) });
  const { mutate } = m;
  useEffect(() => { if (initial) mutate(initial); }, [initial, mutate]);
  const rows = m.data?.rows ?? [];
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Order Lookup</h2>
        <p className="text-sm text-muted-foreground">Ask the member for the last 4 digits of their order number (PB-… or BZR-…).</p>
        <Link to="/admin/sale-evidence" className="text-sm font-semibold text-primary underline-offset-2 hover:underline">Live sale photos, clips and case holds</Link>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(q); }}>
        <Input aria-label="Order number" placeholder="e.g. 4821" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <Button type="submit" disabled={m.isPending}><Search className="mr-1 h-4 w-4" />{m.isPending ? "Searching…" : "Find order"}</Button>
      </form>
      {m.error && <p className="text-sm text-destructive">You don't have access to order lookup.</p>}
      {m.data?.error && <p className="text-sm text-muted-foreground">{m.data.error}</p>}
      {m.isSuccess && !m.data.error && rows.length === 0 && <p className="text-sm text-muted-foreground">No orders end with “{q}”.</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.kind + r.id} className="rounded-xl border bg-card p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <div className="min-w-0">
                <p className="font-mono text-sm font-bold text-primary">{r.orderNumber}</p>
                <p className="truncate text-sm">{r.title}</p>
              </div>
              <p className="shrink-0 font-semibold">${(r.amountCents / 100).toFixed(2)}</p>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {r.kind === "bazaar" ? "PB Bazaar" : "Marketplace / Live"} · {new Date(r.createdAt).toLocaleString()} · {r.status}
              {r.paymentStatus ? ` · payment ${r.paymentStatus}` : ""}{r.shippingStatus ? ` · ${r.shippingStatus.replace(/_/g, " ")}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">Buyer {r.buyer ? `@${r.buyer}` : "—"} · Seller {r.seller ?? "—"}{r.tracking ? ` · Tracking ${r.tracking}` : ""}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
