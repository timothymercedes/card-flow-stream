/**
 * Untracked letter envelope: what the seller does and what happens to the buyer's shipping payment.
 * Choosing the envelope never marks anything shipped. The order moves only when the seller confirms, in their own
 * words, that the stamped envelope was handed to USPS. The only label is the original EasyPost postage; no
 * address sheet or other homemade document is ever produced in its place.
 */
import { useState } from "react";
import { Mail, Truck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tx } from "@/lib/phase2Text";
import { EnvelopePostage } from "./EnvelopePostage";

type Order = { id: string; seller_id: string; title?: string | null; order_number?: string | null; quantity?: number | null; shipping_amount?: number | string | null; ship_name?: string | null; ship_address?: string | null; ship_city?: string | null; ship_state?: string | null; ship_zip?: string | null; ship_country?: string | null };

export function EnvelopeMailing({ order, onConfirmMailed, onUseTracked, onPostage, returnAddressId = null, labelLocked = false }: { order: Order; onConfirmMailed: () => Promise<void>; onUseTracked: () => void; onPostage?: (printed: boolean) => void; returnAddressId?: string | null; labelLocked?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [stamped, setStamped] = useState(false);
  const [saving, setSaving] = useState(false);
  // True once prepaid postage was printed for this order: the seller then needs no stamp.
  const [postage, setPostage] = useState(labelLocked);
  const paid = Number(order.shipping_amount ?? 0);
  return (
    <div data-testid="envelope-mailing" className="mt-2 space-y-2 rounded-lg border border-amber-400/40 bg-amber-500/5 p-3">
      <p className="flex items-center gap-1.5 text-xs font-bold"><Mail className="h-4 w-4 text-amber-300" /> {tx("Letter envelope · no tracking")}</p>
      <p className="text-[11px] leading-snug text-muted-foreground">
        {postage ? tx("Postage printed. Attach it to the envelope, then confirm when it is mailed.") : tx("Generate the postage label below. If prepaid postage is not offered for this order, use your own USPS stamp.")}
        {paid > 0 ? ` ${tx('The buyer paid ${{amount}} for shipping. That amount is kept apart from your earnings; it is not part of the earnings shown for this order and has not been assigned to anyone.', { amount: paid.toFixed(2) })}` : ""}
      </p>
      <p className="text-[11px] leading-snug text-muted-foreground">{tx("This order stays under To ship until you confirm it was mailed. An envelope has no carrier scans, so the buyer confirms when it arrives.")}</p>
      {labelLocked ? <p role="status" className="text-xs text-muted-foreground">Package verified. Label access is locked; contact support if an authorized reprint is needed.</p> : <EnvelopePostage orderId={order.id} returnAddressId={returnAddressId} quantity={order.quantity ?? 1} onPrinted={(printed) => { setPostage(printed); onPostage?.(printed); }} />}
      <div className="flex flex-col gap-2 sm:flex-row">
        {/* Printed postage has to be cancelled before another service can be bought for this order. */}
        {!postage && <button type="button" data-testid="envelope-use-tracked" onClick={onUseTracked} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-bold hover:bg-muted"><Truck className="h-3.5 w-3.5" /> {tx("Use tracked shipping instead")}</button>}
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
