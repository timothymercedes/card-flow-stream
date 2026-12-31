import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Truck, RotateCw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBuyerDeliveryChoices } from "@/lib/buyerDelivery.functions";
import type { DeliveryOption, DeliverySelection } from "@/lib/buyerDelivery";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { DELIVERY_CHECK_LIMIT_MS } from "@/lib/checkoutWait";

type Props = { orderIds: string[]; environment?: "sandbox" | "live"; onContinue: (selection: DeliverySelection | null, option: DeliveryOption | null) => void };
export function BuyerDeliveryChoices({ orderIds, environment = "sandbox", onContinue }: Props) {
  useTxLanguage();
  const live = environment === "live";
  const getChoices = useServerFn(getBuyerDeliveryChoices);
  const [quote, setQuote] = useState<{ token: string; options: DeliveryOption[]; expiresAt: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState("standard");
  const [refresh, setRefresh] = useState(0);
  const ids = orderIds.slice().sort().join(",");
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setQuote(null); setError(null); setSelected("standard");
    // The carrier check never holds a buyer: after the limit it is dropped and standard shipping stays available.
    const giveUp = setTimeout(() => {
      if (cancelled) return;
      cancelled = true; setError("Delivery choices are temporarily unavailable."); setLoading(false);
    }, DELIVERY_CHECK_LIMIT_MS);
    getChoices({ data: { orderIds: ids.split(",").filter(Boolean), environment } }).then((result) => {
      if (cancelled) return;
      if (result.ok) setQuote(result); else setError(result.error);
    }).catch(() => { if (!cancelled) setError("Delivery choices are temporarily unavailable."); })
      .finally(() => { clearTimeout(giveUp); if (!cancelled) setLoading(false); });
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [ids, refresh, getChoices, environment]);
  const option = quote?.options.find((o) => o.id === selected) ?? null;
  // An accepted Vault offer or a live-show win ships by the seller's shipping rules: there is nothing to choose and nothing to retry.
  const noChoices = !!error && error.startsWith("Delivery choices are available for");
  return <section className="space-y-3" aria-label="Choose delivery">
    <h3 className="flex items-center gap-2 font-semibold"><Truck className="size-4 text-primary" /> {tx("Delivery")}</h3>
    <p className="text-xs text-muted-foreground">{live ? tx("Choose standard shipping or pay for a faster service at the carrier's real rate. Delivery times are carrier estimates, not guarantees.") : tx("Test checkout only. Delivery times are carrier estimates, not guarantees.")}</p>
    {loading ? <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" /> <span>{tx("Checking for faster delivery options…")} {tx("You can continue with standard shipping now.")}</span></div> : error ? <>
      <p role="status" className="text-sm text-muted-foreground">{live || noChoices ? tx("Faster delivery services are not available for this order. It ships with the standard shipping shown in your cart.") : error}</p>
      {!noChoices && <Button variant="outline" size="sm" onClick={() => setRefresh((v) => v + 1)}><RotateCw /> Retry</Button>}
    </> : <fieldset className="max-h-72 space-y-2 overflow-y-auto">
      <legend className="sr-only">Delivery service</legend>
      {quote?.options.map((o) => <label key={o.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-accent">
        <input type="radio" name="buyer-delivery" value={o.id} checked={selected === o.id} onChange={() => setSelected(o.id)} className="mt-1 shrink-0 accent-primary" />
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{o.label}</span>
          {o.carrier && <span className="block break-words text-xs text-muted-foreground">{o.carrier} · {o.service}</span>}
          {o.postageCents > o.buyerCents && <span className="block text-xs text-muted-foreground">Seller shipping contribution: ${((o.postageCents - o.buyerCents) / 100).toFixed(2)}</span>}
        </span>
        <span className="shrink-0 text-sm font-semibold">{o.buyerCents === 0 ? "Free" : `$${(o.buyerCents / 100).toFixed(2)}`}</span>
      </label>)}
    </fieldset>}
    <Button className="w-full" data-testid="delivery-continue" disabled={!loading && !error && !option} onClick={() => {
      // Standard shipping is already on the order, so a buyer may go on to payment while carriers are still being asked.
      if (loading) onContinue(null, null);
      else if (quote && option) {
        if (quote.expiresAt <= Date.now()) { setRefresh((v) => v + 1); return; }
        onContinue({ token: quote.token, optionId: option.id }, option);
      } else if (error) onContinue(null, null);
    }}>{loading || error ? tx("Continue with standard shipping") : live ? tx("Continue to payment") : tx("Continue to test payment")}</Button>
  </section>;
}