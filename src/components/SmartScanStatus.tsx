import { useQuery } from "@tanstack/react-query";
import { PackageCheck, Truck, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { CARRIER_STEP_LABEL, carrierStep } from "@/lib/smartScan";

type Scan = { tracking_status: string | null; created_at: string; scan_a: string | null; scan_b: string | null; sub_a: string | null; sub_b: string | null };
type OrderFields = { id: string; tracking_number?: string | null; shipping_status?: string | null; first_scan_at?: string | null; carrier_delivered_at?: string | null };

/**
 * Two separate facts for one parcel: the seller's Smart Scan (preparation evidence, never changed afterwards)
 * and the carrier's own tracking, which alone moves the parcel through accepted, in transit and delivered.
 */
export function SmartScanStatus({ order, reference, verifiedAt }: { order: OrderFields; reference: string; verifiedAt: string }) {
  useTxLanguage();
  const moving = !!order.first_scan_at || ["shipped", "in_transit", "delivered", "delivery_failed", "returned", "lost_package"].includes(order.shipping_status ?? "");
  const q = useQuery({
    queryKey: ["order-latest-carrier-scan", order.id, order.shipping_status ?? "", order.carrier_delivered_at ?? ""], enabled: moving && !!order.tracking_number, staleTime: 60_000,
    queryFn: async () => {
      // Named fields only: the carrier record can hold addresses and is never read whole.
      const { data, error } = await supabase.from("shipment_events")
        .select("tracking_status, created_at, scan_a:raw->tracking_status->>status_date, scan_b:raw->>status_date, sub_a:raw->tracking_status->substatus->>code, sub_b:raw->substatus->>code")
        .eq("order_id", order.id).in("source", ["shippo_webhook", "shippo_recovery", "carrier_easypost"]).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      const rows = ((data ?? []) as unknown as Scan[]).map((r) => ({ status: r.tracking_status, substatus: r.sub_a ?? r.sub_b, at: r.scan_a ?? r.scan_b ?? r.created_at }));
      rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      return rows[0] ?? null;
    },
  });
  const latest = q.data ?? null;
  const step = carrierStep(order, latest ? { tracking_status: latest.status, substatus: latest.substatus } : null);
  const at = step === "prepared" ? null : latest?.at ?? order.carrier_delivered_at ?? order.first_scan_at ?? null;
  const problem = step === "exception";
  return (
    <div className="min-w-0 space-y-1.5 text-[10px]" data-testid="smart-scan-status">
      <div>
        <p className="flex items-center gap-1 font-semibold text-primary"><PackageCheck className="h-3 w-3 shrink-0" />{tx("Package prepared (PB Smart Scan)")}</p>
        <p className="mt-0.5 text-muted-foreground">{new Date(verifiedAt).toLocaleString()} · {reference}</p>
        <p className="text-muted-foreground">{tx("Seller's preparation evidence. It does not show where the parcel is.")}</p>
      </div>
      <div className="border-t border-primary/15 pt-1.5">
        <p className={`flex items-center gap-1 font-semibold ${problem ? "text-destructive" : "text-foreground"}`}>
          {problem ? <AlertTriangle className="h-3 w-3 shrink-0" /> : <Truck className="h-3 w-3 shrink-0" />}
          {tx("Carrier tracking")}: {tx(CARRIER_STEP_LABEL[step])}
        </p>
        <p className="mt-0.5 text-muted-foreground">
          {at ? `${new Date(at).toLocaleString()} · ${tx("Confirmed by the carrier")}`
            : step === "delivered_unconfirmed" ? tx("The carrier has not confirmed this delivery.")
            : tx("Updates here come only from the carrier's own scans.")}
        </p>
      </div>
    </div>
  );
}
