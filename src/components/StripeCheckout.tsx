import { useEffect, useState } from "react";
import { useCheckoutEnvironment, checkoutStripeJs } from "@/lib/checkoutStripeJs";
import type { Stripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { useServerFn } from "@tanstack/react-start";
import { createMarketplaceCheckout } from "@/lib/stripe-connect.functions";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { Loader2 } from "lucide-react";
import { BuyerDeliveryChoices } from "@/components/BuyerDeliveryChoices";
import { Button } from "@/components/ui/button";
import type { DeliverySelection, DeliveryOption } from "@/lib/buyerDelivery";
import { chargeTotalCents, type ChargeLine } from "@/lib/checkoutBreakdown";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { useBuyerFeeLabel } from "@/hooks/useBuyerFeeLabel";
import { renameBuyerFeeLine } from "@/lib/buyerFeeLabel";

interface Props {
  sellerId: string;
  subtotalCents: number;
  orderId?: string;
  orderIds?: string[];
  onSuccess?: (paymentIntentId: string) => void;
  returnUrl?: string;
}

export function StripeCheckout(props: Props) {
  useTxLanguage();
  const feeLabel = useBuyerFeeLabel();
  const create = useServerFn(createMarketplaceCheckout);
  const environment = useCheckoutEnvironment();
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null);
  useEffect(() => {
    setStripePromise(environment ? checkoutStripeJs(environment).catch(() => null) : null);
  }, [environment]);
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<string>();
  const [lines, setLines] = useState<ChargeLine[]>();
  const [version, setVersion] = useState(0);
  const [delivery, setDelivery] = useState<{ selection: DeliverySelection | null; option: DeliveryOption | null } | null>(null);
  const ids = (props.orderIds ?? (props.orderId ? [props.orderId] : [])).join(",");
  const testCheckout = environment === "sandbox";
  // Buyers choose their delivery service first on every checkout; when no faster service can be offered the order keeps its standard shipping.
  const testDelivery = !!environment;
  useEffect(() => { setDelivery(null); }, [ids, props.sellerId]);
  useEffect(() => {
    let cancelled = false;
    setSecret(undefined); setError(undefined); setLines(undefined);
    if (!environment || (testDelivery && !delivery)) return;
    void (async () => {
      try {
        const result = await create({ data: {
          sellerId: props.sellerId, orderIds: ids.split(",").filter(Boolean),
          environment,
          ...(delivery?.selection ? { deliverySelection: delivery.selection } : {}),
          returnUrl: `${window.location.origin}/checkout/return?test=${environment === "sandbox"}&session_id={CHECKOUT_SESSION_ID}`,
        } });
        if ("error" in result) throw new Error(result.error);
        if (!result.clientSecret) throw new Error("Stripe did not return a checkout.");
        if (!cancelled) { setLines(result.breakdown); setSecret(result.clientSecret); }
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : "Unable to start checkout"); }
    })();
    return () => { cancelled = true; };
  }, [props.sellerId, ids, create, version, delivery, testDelivery, environment]);
  if (testDelivery && !delivery) return <BuyerDeliveryChoices key={`${props.sellerId}:${ids}`} orderIds={ids.split(",").filter(Boolean)} environment={environment ?? "sandbox"} onContinue={(selection, option) => setDelivery({ selection, option })} />;
  return <div className="space-y-4">
    {delivery?.option && <div className="flex items-start justify-between gap-2 border-b border-border pb-3"><div className="min-w-0 text-sm"><p className="font-medium">{delivery.option.label}</p><p className="text-muted-foreground">{tx("Delivery")}: {delivery.option.buyerCents === 0 ? tx("Free") : `$${(delivery.option.buyerCents / 100).toFixed(2)}`}</p></div><Button variant="ghost" size="sm" onClick={() => setDelivery(null)}>{tx("Change")}</Button></div>}
    {testCheckout && <p className="border-b border-border pb-3 text-sm text-muted-foreground" role="status">{tx("Test mode — no real money charged; your orders remain unpaid.")}</p>}
    {lines && !error && (
      <dl aria-label={tx("Order total")} data-testid="checkout-breakdown" className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-sm">
        {lines.map((l) => <div key={l.key} className="flex items-center justify-between gap-3 text-muted-foreground"><dt>{renameBuyerFeeLine(l.label, feeLabel)}</dt><dd className="tabular-nums">${(l.cents / 100).toFixed(2)}</dd></div>)}
        <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-1 font-bold text-foreground"><dt>{tx("Total charged")}</dt><dd className="tabular-nums">${(chargeTotalCents(lines) / 100).toFixed(2)}</dd></div>
      </dl>
    )}
    {error ? <div role="alert" data-testid="checkout-error" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
      <p className="text-sm font-semibold text-destructive">{memberErrorText(error, "Unable to start checkout")}</p>
      {!/expired/i.test(error) && <p className="text-xs text-muted-foreground">{tx("Your order is saved in your cart and you were not charged.")}</p>}
      <Button variant="outline" size="sm" onClick={() => setVersion((v) => v + 1)}>{tx("Try again")}</Button>
    </div> : secret ?
      <EmbeddedCheckoutProvider key={secret} stripe={stripePromise} options={{ clientSecret: secret }}><EmbeddedCheckout /></EmbeddedCheckoutProvider> :
      <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={tx("Loading checkout")} /></div>}
    <FinalSaleNotice variant="full" context="checkout" />
  </div>;
}
