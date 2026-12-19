import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tx } from "@/lib/phase2Text";

type Row = { id: string; tracking_status: string | null; shipping_status: string | null; location: string | null; message: string | null; created_at: string; scan_a: string | null; scan_b: string | null; eta: string | null };
const STATUS: Record<string, string> = { PRE_TRANSIT: "Label created", TRANSIT: "In transit", DELIVERED: "Delivered", RETURNED: "Returned to sender", FAILURE: "Delivery problem" };

/** Carrier scans for one order, newest first, with the carrier's own times and places. Buyers and sellers read only their own orders. */
export function OrderTrackingHistory({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["order-tracking-history", orderId], enabled: open, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("shipment_events")
        .select("id, tracking_status, shipping_status, location, message, created_at, scan_a:raw->tracking_status->>status_date, scan_b:raw->>status_date, eta:raw->>eta")
        .eq("order_id", orderId).in("source", ["shippo_webhook", "shippo_recovery", "carrier_easypost"]).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, at: r.scan_a ?? r.scan_b ?? r.created_at }));
      rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      const delivered = rows.some((r) => r.tracking_status === "DELIVERED");
      const eta = delivered ? null : rows.find((r) => r.eta && Number.isFinite(Date.parse(r.eta)))?.eta ?? null;
      return { rows, eta };
    },
  });
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-[11px] font-semibold text-primary underline">
        {open ? tx("Hide tracking history") : tx("Tracking history")}
      </button>
      {open && <div className="mt-2 rounded-xl border border-border p-3 text-[11px]">
        {q.isPending ? <p className="text-muted-foreground">{tx("Loading…")}</p>
          : q.isError ? <p role="alert" className="text-destructive">{tx("Tracking history couldn't be loaded. Please try again.")}</p>
          : <>
            {q.data.eta && <p className="mb-2 font-semibold">{tx("Estimated delivery")}: {new Date(q.data.eta).toLocaleDateString()}</p>}
            {q.data.rows.length === 0 ? <p className="text-muted-foreground">{tx("No carrier updates yet.")}</p>
              : <ol className="space-y-2">{q.data.rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
                  <time dateTime={r.at} className="whitespace-nowrap text-muted-foreground">{new Date(r.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                  <span className="min-w-0 break-words"><span className="font-semibold">{r.message || tx(STATUS[r.tracking_status ?? ""] ?? "Carrier update")}</span>{r.location && <span className="text-muted-foreground"> · {r.location}</span>}</span>
                </li>))}</ol>}
          </>}
      </div>}
    </div>
  );
}
