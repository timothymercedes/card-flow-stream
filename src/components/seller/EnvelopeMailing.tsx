/**
 * Untracked letter envelope: what the seller does and what happens to the buyer's shipping payment.
 * Choosing the envelope never marks anything shipped. The order moves only when the seller confirms, in their own
 * words, that the stamped envelope was handed to USPS. The address sheet is not postage; it can be printed and
 * downloaded before and after mailing.
 */
import { useState } from "react";
import { Download, Mail, Printer, Truck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { envelopeSlipHtml, slipFileName, slipReady, type EnvelopeSlip } from "@/lib/envelopeSlip";
import { tx } from "@/lib/phase2Text";
import { EnvelopePostage } from "./EnvelopePostage";

type Order = { id: string; seller_id: string; title?: string | null; order_number?: string | null; quantity?: number | null; shipping_amount?: number | string | null; ship_name?: string | null; ship_address?: string | null; ship_city?: string | null; ship_state?: string | null; ship_zip?: string | null; ship_country?: string | null };

async function buildSlip(o: Order): Promise<EnvelopeSlip | null> {
  const { data: me } = await supabase.from("profiles").select("full_name, address_line1, address_city, address_state, address_zip, address_country").eq("id", o.seller_id).maybeSingle();
  const from = (me ?? {}) as Record<string, string | null>;
  const slip: EnvelopeSlip = {
    orderNumber: o.order_number || o.id.slice(0, 8), item: o.title || "Order", quantity: Number(o.quantity ?? 1) || 1,
    to: { name: o.ship_name, line1: o.ship_address, city: o.ship_city, state: o.ship_state, zip: o.ship_zip, country: o.ship_country },
    from: { name: from["full_name"], line1: from["address_line1"], city: from["address_city"], state: from["address_state"], zip: from["address_zip"], country: from["address_country"] },
  };
  return slipReady(slip) ? slip : null;
}

/** Print and download the address sheet. Used before mailing and again on a mailed order, for reprints. */
export function EnvelopeAddressSheet({ order, compact = false }: { order: Order; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const run = async (mode: "print" | "download") => {
    setBusy(true);
    try {
      const slip = await buildSlip(order);
      if (!slip) { toast.error(tx("The buyer's address is not available for this order, so the address sheet cannot be made.")); return; }
      const url = URL.createObjectURL(new Blob([envelopeSlipHtml(slip)], { type: "text/html" }));
      if (mode === "download") {
        const a = document.createElement("a");
        a.href = url; a.download = slipFileName(slip.orderNumber); document.body.appendChild(a); a.click(); a.remove();
      } else {
        const w = window.open(url, "_blank");
        if (!w) toast.error(tx("Your browser blocked the new window. Allow pop-ups for this site, or use Download."));
        else w.addEventListener("load", () => { try { w.print(); } catch { /* the seller can print from the browser menu */ } });
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally { setBusy(false); }
  };
  const cls = compact ? "inline-flex items-center gap-1 text-[11px] font-semibold text-primary disabled:opacity-50" : "inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted disabled:opacity-50";
  return (
    <div className={compact ? "mt-1 flex flex-wrap gap-3" : "flex gap-2"}>
      <button type="button" data-testid="envelope-print" disabled={busy} onClick={() => run("print")} className={cls}><Printer className="h-3.5 w-3.5" /> {compact ? tx("Reprint address sheet") : tx("Print address sheet")}</button>
      <button type="button" data-testid="envelope-download" disabled={busy} onClick={() => run("download")} className={cls}><Download className="h-3.5 w-3.5" /> {tx("Download")}</button>
    </div>
  );
}

export function EnvelopeMailing({ order, onConfirmMailed, onUseTracked, returnAddressId = null }: { order: Order; onConfirmMailed: () => Promise<void>; onUseTracked: () => void; returnAddressId?: string | null }) {
  const [asking, setAsking] = useState(false);
  const [stamped, setStamped] = useState(false);
  const [saving, setSaving] = useState(false);
  // True once prepaid postage was printed for this order: the seller then needs no stamp.
  const [postage, setPostage] = useState(false);
  const paid = Number(order.shipping_amount ?? 0);
  return (
    <div data-testid="envelope-mailing" className="mt-2 space-y-2 rounded-lg border border-amber-400/40 bg-amber-500/5 p-3">
      <p className="flex items-center gap-1.5 text-xs font-bold"><Mail className="h-4 w-4 text-amber-300" /> {tx("Letter envelope · no tracking")}</p>
      <p className="text-[11px] leading-snug text-muted-foreground">
        {postage ? tx("Postage printed. Attach it to the envelope, then confirm when it is mailed.") : tx("PullBid Live cannot print postage for a letter envelope yet, so no postage was bought for this order. Use your own USPS stamp.")}
        {paid > 0 ? ` ${tx('The buyer paid ${{amount}} for shipping. That amount is kept apart from your earnings; it is not part of the earnings shown for this order and has not been assigned to anyone.', { amount: paid.toFixed(2) })}` : ""}
      </p>
      <p className="text-[11px] leading-snug text-muted-foreground">{tx("This order stays under To ship until you confirm it was mailed. An envelope has no carrier scans, so the buyer confirms when it arrives.")}</p>
      <EnvelopePostage orderId={order.id} returnAddressId={returnAddressId} onPrinted={setPostage} />
      <EnvelopeAddressSheet order={order} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" data-testid="envelope-use-tracked" onClick={onUseTracked} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted"><Truck className="h-3.5 w-3.5" /> {tx("Use tracked shipping instead")}</button>
        <button type="button" data-testid="envelope-mailed" onClick={() => { setStamped(false); setAsking(true); }} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{tx("I mailed this envelope")}</button>
      </div>
      <Dialog open={asking} onOpenChange={(v) => !saving && setAsking(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tx("Confirm you mailed it")}</DialogTitle>
            <DialogDescription>{tx("This tells the buyer the envelope is on its way and starts the wait for delivery. It cannot be undone here.")}</DialogDescription>
          </DialogHeader>
          <label className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-sm">
            <input type="checkbox" data-testid="envelope-stamped" checked={stamped} onChange={(e) => setStamped(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
            <span>{postage ? tx("I attached the printed postage to this envelope and handed it to USPS (a mailbox, a carrier or a Post Office).") : tx("I put a stamp on this envelope and handed it to USPS (a mailbox, a carrier or a Post Office).")}</span>
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={() => setAsking(false)} className="min-h-11 flex-1 rounded-lg border border-border text-sm font-bold">{tx("Not yet")}</button>
            <button type="button" data-testid="envelope-confirm" disabled={!stamped || saving} onClick={async () => { setSaving(true); try { await onConfirmMailed(); setAsking(false); } finally { setSaving(false); } }} className="min-h-11 flex-1 rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{saving ? tx("Saving…") : tx("Yes, it is mailed")}</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
