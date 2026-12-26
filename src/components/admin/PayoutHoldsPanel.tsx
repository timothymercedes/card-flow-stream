import { PagedRecords } from '@/components/admin/ManagementKit';
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { listPayoutHoldsFn, adminReleasePayout } from "@/lib/payouts.functions";

type HoldRow = Awaited<ReturnType<typeof listPayoutHoldsFn>>["holds"][number];

const SIGNAL_LABEL: Record<string, string> = {
  tracking_unverified: "Tracking not verified by carrier",
  tracking_reused: "Tracking number reused",
  very_high_order_value: "Very high order value",
  unusual_order_value: "Unusual order value",
  repeated_buyer_orders: "Repeated orders from same buyer",
  new_buyer_account: "Brand-new buyer account",
  buyer_seller_linked: "Buyer and seller accounts look linked",
  unusually_fast_delivery: "Unusually fast delivery",
};

export function PayoutHoldsPanel() {
  const list = useServerFn(listPayoutHoldsFn);
  const release = useServerFn(adminReleasePayout);
  const [rows, setRows] = useState<HoldRow[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows((await list({})).holds); } catch (e) { toast.error((e as Error).message); setRows([]); }
  }, [list]);
  useEffect(() => { load(); }, [load]);

  const onRelease = async (orderId: string) => {
    const reason = (notes[orderId] ?? "").trim();
    if (reason.length < 3) { toast.error("Write a short reason for the record first."); return; }
    setBusy(orderId);
    try {
      const r = await release({ data: { orderId, reason } });
      toast.success(r.stillBlocked ? "Hold cleared, but another safety check still blocks this payout." : "Payout hold released.");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(null); }
  };

  return (
    <section className="space-y-2" data-testid="payout-holds">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-bold"><Lock className="h-4 w-4" /> Payout holds</h3>
        <button onClick={load} className="inline-flex items-center gap-1 text-xs text-muted-foreground"><RefreshCw className="h-3 w-3" /> Refresh</button>
      </div>
      {rows === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No payouts are on hold.</p>
      ) : <PagedRecords rows={rows} as="div" label="holds">{(page) => page.map((r) => (
        <div key={r.order_id} className="rounded-xl border border-border bg-card p-3 text-xs">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <p className="min-w-0 truncate font-semibold">{r.title ?? "Order"}</p>
            <p className="shrink-0 font-bold">${(r.amount_cents / 100).toFixed(2)}</p>
          </div>
          <p className="mt-0.5 text-muted-foreground">Reason: {r.reason.replace(/_/g, " ")}{r.carrier_delivered_at ? ` · delivered ${new Date(r.carrier_delivered_at).toLocaleString()}` : ""}</p>
          {r.signals.length > 0 && (
            <ul className="mt-1 list-disc pl-4 text-amber-600">
              {r.signals.map((s) => <li key={s}>{SIGNAL_LABEL[s] ?? s}</li>)}
            </ul>
          )}
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <input
              value={notes[r.order_id] ?? ""}
              onChange={(e) => setNotes((n) => ({ ...n, [r.order_id]: e.target.value }))}
              placeholder="Reason for releasing (saved to audit log)"
              aria-label="Release reason"
              className="min-w-0 rounded-lg border border-border bg-background px-2 py-1.5"
            />
            <button
              disabled={busy === r.order_id}
              onClick={() => onRelease(r.order_id)}
              className="shrink-0 rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
            >Release</button>
          </div>
        </div>
      ))}</PagedRecords>}
    </section>
  );
}
