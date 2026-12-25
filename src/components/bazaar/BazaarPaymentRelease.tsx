import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCents } from "@/lib/bazaar";
import { getBazaarPaymentRelease, setBazaarLivePayments } from "@/lib/bazaarCheckout.functions";

/**
 * Owner only: opens or closes real PB Bazaar payments on the published site. The database decides who the Owner is and
 * keeps every change with its note; staff who are not the Owner see nothing here.
 */
export function BazaarPaymentRelease() {
  const qc = useQueryClient();
  const read = useServerFn(getBazaarPaymentRelease);
  const save = useServerFn(setBazaarLivePayments);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const release = useQuery({ queryKey: ["bz-payment-release"], queryFn: () => read() });
  const r = release.data;
  if (!r || (!r.applied && r.reason === "owner_only")) return null;
  if (!r.applied) return <section data-testid="bazaar-payment-release" className="pb-panel space-y-1 p-4"><h2 className="font-semibold">Real payments</h2><p className="text-sm text-muted-foreground">Closed. The database change for real PB Bazaar payments is prepared and waits for the Owner's approval. Until then shoppers on the live site see "checkout isn't open yet".</p></section>;
  const change = async () => {
    const on = !r.liveEnabled;
    if (note.trim().length < 10) { toast.error("Write a note of at least 10 characters."); return; }
    if (!confirm(on ? "Open real PB Bazaar payments on the live site? Shoppers will be charged real money, and each order must then be bought from the supplier by hand." : "Close real PB Bazaar payments? New checkouts stop at once. Orders already paid still ship and can be refunded.")) return;
    setBusy(true);
    try {
      const result = await save({ data: { on, note } });
      if (!result.ok) { toast.error(result.message); return; }
      toast.success(on ? "Real PB Bazaar payments are open" : "Real PB Bazaar payments are closed");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["bz-payment-release"] });
    } catch { toast.error("The change could not be saved. Nothing was changed."); }
    finally { setBusy(false); }
  };
  return <section data-testid="bazaar-payment-release" className="pb-panel space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Real payments</h2><span className={`pb-chip ${r.liveEnabled ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{r.liveEnabled ? "Open on the live site" : "Closed"}</span></div>
    <p className="text-sm text-muted-foreground">Real orders paid: {r.realPaidOrders} · received {formatCents(r.realPaidCents)} · waiting for payment: {r.realUnpaidOpen}. Test orders are never counted here.</p>
    <div className="space-y-1"><Label htmlFor="bz-release-note">Note for the record</Label><Input id="bz-release-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Why this is being changed" /></div>
    <Button variant={r.liveEnabled ? "outline" : "default"} disabled={busy} onClick={() => void change()}>{r.liveEnabled ? "Close real payments" : "Open real payments"}</Button>
  </section>;
}
