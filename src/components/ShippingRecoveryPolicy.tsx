import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useState } from "react";
import { ChevronDown, ChevronUp, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Pre-activation disclosure; never presents simulated debts as actual balances. */
export function ShippingRecoveryPolicy() {
  useTxLanguage();
  const [expanded, setExpanded] = useState(false);
  return <section className={`mt-4 border-t border-border pt-4 ${expanded ? "pb-24 sm:pb-4" : "pb-4"}`} aria-label={tx("Shipping cost recovery policy")}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Truck className="size-4 shrink-0" /> Shipping cost recovery</h3>
        <p className="mt-1 text-xs text-muted-foreground">{tx("Upcoming policy — automatic shipping recovery is not active.")}</p>
      </div>
      <Button variant="ghost" size="icon" aria-expanded={expanded} aria-controls="shipping-recovery-policy" aria-label={tx(expanded ? "Hide shipping recovery policy" : "Read shipping recovery policy")} onClick={() => setExpanded((v) => !v)}>
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </Button>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">{tx("Sellers cover app-label postage above the buyer’s shipping payment, including seller-selected free shipping.")}</p>
    {expanded && <div id="shipping-recovery-policy" className="mt-3 space-y-2 text-xs text-muted-foreground">
      <p>{tx("If earnings have already been paid, the exact postage shortfall becomes a shipping balance owed. Only future available seller earnings may be used to recover it.")}</p>
      <p>{tx("If available earnings are insufficient, recovery is partial and the remaining balance carries forward. Reserved, disputed, locked, or otherwise unavailable funds are not used.")}</p>
      <p>{tx("Each adjustment is recorded and the seller is notified. Duplicate carrier transactions or recovery requests never create duplicate deductions.")}</p>
      <p>{tx("Confirmed label refunds remove the corresponding debt and restore amounts already recovered. Pending refund requests do not restore earnings.")}</p>
      <p>{tx("Completed Stripe transfers are not reversed. A seller’s bank account is never charged without separate authorization.")}</p>
    </div>}
  </section>;
}