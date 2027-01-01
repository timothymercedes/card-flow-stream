import { useEffect, useState } from "react";
import { useCheckoutEnvironmentState, checkoutStripeJs } from "@/lib/checkoutStripeJs";
import { PaymentFormProblem } from "@/components/PaymentFormProblem";
import type { Stripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { useServerFn } from "@tanstack/react-start";
import { createMarketplaceCheckout } from "@/lib/stripe-connect.functions";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { Loader2 } from "lucide-react";
import { BuyerDeliveryChoices } from "@/components/BuyerDeliveryChoices";
import { Button } from "@/components/ui/button";
import type { DeliverySelection, BuyerDeliveryOption as DeliveryOption } from "@/lib/buyerDelivery";
import { chargeTotalCents, type ChargeLine } from "@/lib/checkoutBreakdown";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { useBuyerFeeLabel } from "@/hooks/useBuyerFeeLabel";
import { renameBuyerFeeLine } from "@/lib/buyerFeeLabel";
import { PAYMENT_SLOW_MS, PAYMENT_STALLED_MS, type CheckoutWaitStage } from "@/lib/checkoutWait";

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
  const { environment, state: paymentsState, retry: recheckPayments } = useCheckoutEnvironmentState();
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null);
  const [version, setVersion] = useState(0);
  // The card form itself (Stripe's script and this site's key) can fail to load; that is reported, never left blank.
  const [formFailed, setFormFailed] = useState(false);
  useEffect(() => {
    setFormFailed(false);
    if (!environment) { setStripePromise(null); return; }
    let active = true;
    const loaded = checkoutStripeJs(environment).then((stripe) => { if (!stripe) throw new Error("Payment form unavailable"); return stripe; });
    loaded.catch(() => { if (active) setFormFailed(true); });
    setStripePromise(loaded.catch(() => null));
    return () => { active = false; };
  }, [environment, version]);
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<string>();
  const [lines, setLines] = useState<ChargeLine[]>();
  const [stage, setStage] = useState<CheckoutWaitStage>("preparing");
  const [delivery, setDelivery] = useState<{ selection: DeliverySelection | null; option: DeliveryOption | null } | null>(null);
  const ids = (props.orderIds ?? (props.orderId ? [props.orderId] : [])).join(",");
  const testCheckout = environment === "sandbox";
  // Buyers choose their delivery service first on every checkout; when no faster service can be offered the order keeps its standard shipping.
  const testDelivery = !!environment;
  useEffect(() => { setDelivery(null); }, [ids, props.sellerId]);
  useEffect(() => {
    let cancelled = false;
    setSecret(undefined); setError(undefined); setLines(undefined); setStage("preparing");
    if (!environment || (testDelivery && !delivery)) return;
    // The request keeps running while the buyer is told more; Try again starts a fresh one (safe: the payment page is reused).
    const slow = setTimeout(() => { if (!cancelled) setStage("slow"); }, PAYMENT_SLOW_MS);
    const stalled = setTimeout(() => { if (!cancelled) setStage("stalled"); }, PAYMENT_STALLED_MS);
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
      finally { clearTimeout(slow); clearTimeout(stalled); }
    })();
    return () => { cancelled = true; clearTimeout(slow); clearTimeout(stalled); };
  }, [props.sellerId, ids, create, version, delivery, testDelivery, environment]);
  // Whether payments can be taken here is asked first; no answer, or "not open", is said instead of waiting forever.
  if (paymentsState === "unreachable") return <PaymentFormProblem onRetry={recheckPayments} message="Payments could not be reached. Check your connection and try again." />;
  if (paymentsState === "closed") return <PaymentFormProblem onRetry={recheckPayments} message="Payments are not available right now." />;
  if (environment && !delivery) return <BuyerDeliveryChoices key={`${props.sellerId}:${ids}`} orderIds={ids.split(",").filter(Boolean)} environment={environment} onContinue={(selection, option) => setDelivery({ selection, option })} />;
  return <div className="space-y-4">
    {delivery?.option && <div className="flex items-start justify-between gap-2 border-b border-border pb-3"><div className="min-w-0 text-sm"><p className="font-medium">{delivery.option.label}</p><p className="text-muted-foreground">{tx("Delivery")}: {delivery.option.buyerCents === 0 ? tx("Free") : `$${(delivery.option.buyerCents / 100).toFixed(2)}`}</p></div><Button variant="ghost" size="sm" onClick={() => setDelivery(null)}>{tx("Change")}</Button></div>}
    {testCheckout && <p className="border-b border-border pb-3 text-sm text-muted-foreground" role="status">{tx("Test mode — no real money charged; your orders remain unpaid.")}</p>}
    {lines && !error && (
      <dl aria-label={tx("Order total")} data-testid="checkout-breakdown" className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-sm">
        {lines.map((l) => <div key={l.key} className="flex items-center justify-between gap-3 text-muted-foreground"><dt>{renameBuyerFeeLine(l.label, feeLabel)}</dt><dd className="tabular-nums">${(l.cents / 100).toFixed(2)}</dd></div>)}
        <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-1 font-bold text-foreground"><dt>{tx("Total charged")}</dt><dd className="tabular-nums">${(chargeTotalCents(lines) / 100).toFixed(2)}</dd></div>
      </dl>
    )}
    {error || formFailed ? <div role="alert" data-testid="checkout-error" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
      <p className="text-sm font-semibold text-destructive">{error ? memberErrorText(error, "Unable to start checkout") : tx("The payment form could not be loaded. Check your connection and try again.")}</p>
      {!/expired/i.test(error ?? "") && <p className="text-xs text-muted-foreground">{tx("Your order is saved in your cart and you were not charged.")}</p>}
      <Button variant="outline" size="sm" onClick={() => setVersion((v) => v + 1)}>{tx("Try again")}</Button>
    </div> : secret ?
      <div className="overflow-hidden rounded-xl border border-border bg-card" data-testid="marketplace-payment-form">
        <EmbeddedCheckoutProvider key={secret} stripe={stripePromise} options={{ clientSecret: secret }}><EmbeddedCheckout /></EmbeddedCheckoutProvider>
      </div> :
      <div role="status" data-testid="checkout-preparing" className="flex flex-col items-center gap-2 px-4 py-6 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden />
        <p className="text-sm font-medium">{tx("Preparing your secure payment…")}</p>
        {stage !== "preparing" && <p className="text-xs text-muted-foreground">{tx("This is taking longer than usual. Your order is saved and nothing has been charged.")}</p>}
        {stage === "stalled" && <Button variant="outline" size="sm" onClick={() => setVersion((v) => v + 1)}>{tx("Try again")}</Button>}
      </div>}
    <FinalSaleNotice variant="full" context="checkout" />
  </div>;
}
