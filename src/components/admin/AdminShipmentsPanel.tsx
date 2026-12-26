import { ManagementPagination } from "@/components/ManagementPagination";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getShippoStatus, listAllShipmentsFn } from "@/lib/shippo.functions";
import { ShippingProvidersCard } from "./ShippingProvidersCard";
import { SellerPostageCard } from "./SellerPostageCard";

type Filter = "all" | "problems" | "delayed";

export function AdminShipmentsPanel() {
  const status = useServerFn(getShippoStatus);
  const list = useServerFn(listAllShipmentsFn);
  const [st, setSt] = useState<Awaited<ReturnType<typeof getShippoStatus>> | null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof listAllShipmentsFn>> | null>(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>("all");
  const [err, setErr] = useState("");
  useEffect(() => { status().then(setSt).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { setData(null); list({ data: { filter, page } }).then(setData).catch((e) => setErr(e.message)); }, [filter, page]);
  return <div className="space-y-4">
    <ShippingProvidersCard />
    <SellerPostageCard />
    <Card className="p-4">
      <h2 className="mb-2 font-semibold">Historical Shippo records</h2>
      <p className="mb-2 text-xs text-muted-foreground">New postage uses EasyPost only. This information is retained for earlier shipments.</p>
      {!st ? <p className="text-sm text-muted-foreground">Checking…</p> : <div className="grid gap-1 text-sm sm:grid-cols-2">
        <p>Mode: <strong>{st.mode === "test" ? "Test (no real postage)" : st.mode}</strong></p>
        <p>Reachable: <strong>{st.reachable ? "Yes" : "No"}</strong></p>
        <p>Tracking updates secret: <strong>{st.webhookSecretSet ? "Set" : "Missing"}</strong></p>
        <p>Last tracking update: <strong>{st.lastWebhookAt ? new Date(st.lastWebhookAt).toLocaleString() : "None yet"}</strong></p>
        <p className="sm:col-span-2 break-words">Carriers: {st.carriers.join(", ") || "none"}</p>
      </div>}
    </Card>
    {st && <Card className="p-4">
      <h2 className="mb-2 font-semibold">Tracking recovery</h2>
      <div className="grid gap-1 text-sm sm:grid-cols-2">
        <p>Five-minute recovery: <strong>{st.tracking.recoveryActive ? "Reads carrier history" : "Waiting for live carrier mode"}</strong></p>
        <p>Parcels on their way: <strong>{st.tracking.parcelsOnTheWay ?? "—"}</strong></p>
        <p>Missed updates recovered (24 hours): <strong>{st.tracking.recoveredLastDay ?? "—"}</strong></p>
        <p>Last recovered update: <strong>{st.tracking.lastRecoveredAt ? new Date(st.tracking.lastRecoveredAt).toLocaleString() : "None yet"}</strong></p>
        <p>Updates that failed and will be retried: <strong>{st.tracking.unfinishedUpdates ?? "—"}</strong></p>
        <p>In transit more than 10 days: <strong>{st.tracking.parcelsOverdue ?? "—"}</strong></p>
      </div>
    </Card>}
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">All shipments</h2>
        {(["all", "delayed", "problems"] as const).map((f) => <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => { setFilter(f); setPage(1); }}>
          {f === "all" ? "All" : f === "delayed" ? "No scan 48h+" : "Failed / returned / lost"}
        </Button>)}
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {data && <><p className="text-xs text-muted-foreground">{data.orderTotal} matching order shipments · {data.tradeTotal} matching trades</p><ManagementPagination page={page} pages={data.pages} onPage={setPage} /></>}
      {!data ? <p className="text-sm text-muted-foreground">Loading…</p> : <div className="max-h-[32rem] space-y-2 overflow-auto">
        {data.orders.map((o: any) => <div key={o.id} className="rounded border border-border p-2 text-sm">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><p className="truncate font-medium">{o.title}</p><span className="text-xs">{String(o.shipping_status).replace(/_/g, " ")}</span></div>
          <p className="text-xs text-muted-foreground break-all">{o.carrier ?? "Letter / unconfirmed purchase"} · {o.tracking_number ?? (o.envelope_mailed_at ? "Untracked envelope mailed" : "Untracked postage or purchase awaiting confirmation")} · seller @{o.seller} → buyer @{o.buyer}</p>
          <p className="text-xs text-muted-foreground">
            {o.signature_required ? "Signature · " : ""}{o.shipment_insured_cents ? `Insured $${(o.shipment_insured_cents / 100).toFixed(2)} · ` : ""}
            {o.label_refund_status ? `Label refund ${String(o.label_refund_status).toLowerCase()} · ` : ""}{o.disputed ? "Open dispute · " : ""}
            {o.carrier_delivered_at ? `Delivered ${new Date(o.carrier_delivered_at).toLocaleString()}` : o.label_purchased_at ? `Label ${new Date(o.label_purchased_at).toLocaleDateString()}` : ""}
          </p>
        </div>)}
        {data.orders.length === 0 && <p className="text-sm text-muted-foreground">No order shipments here.</p>}
        {filter === "all" && data.trades.length > 0 && <h3 className="pt-2 text-sm font-semibold">Trades</h3>}
        {filter === "all" && data.trades.map((t: any) => <div key={t.id} className="rounded border border-border p-2 text-xs">
          <p>@{t.fromName} → @{t.toName}: {t.from_carrier ?? "—"} {t.from_tracking ?? "not shipped"} · {t.from_carrier_delivered_at ? "delivered" : (t.from_carrier_status ?? "")}</p>
          <p>@{t.toName} → @{t.fromName}: {t.to_carrier ?? "—"} {t.to_tracking ?? "not shipped"} · {t.to_carrier_delivered_at ? "delivered" : (t.to_carrier_status ?? "")}</p>
        </div>)}
      </div>}
    </Card>
  </div>;
}
