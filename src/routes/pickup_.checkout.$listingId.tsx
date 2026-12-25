import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { checkoutStripeJs, usePaymentFormFailed } from "@/lib/checkoutStripeJs";
import { PaymentFormProblem } from "@/components/PaymentFormProblem";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { ArrowLeft, Loader2, MapPin, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, PageTitle, Panel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { money } from "@/lib/pickupCenter";
import { cancelPickupCheckoutFn, getPickupCheckoutStatus, startPickupCheckoutFn } from "@/lib/pickupCheckout.functions";
import { PickupIdCheck } from "@/components/pickup/PickupIdCheck";
import { getCompensationWalletFn } from "@/lib/pickupCenter.functions";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

// The server says which payment account this address uses and whether checkout may start: real payments on the
// published site once the Owner opened them, test payments only on the separate test copy. A failed or closed answer
// shows "checkout isn't open" and loads no payment form; nothing ever falls back to a test payment.

export const Route = createFileRoute("/pickup_/checkout/$listingId")({
  component: PickupCheckout,
  head: () => ({ meta: [
    { title: "Local Pickup checkout — PullBid Live" }, { name: "description", content: "See the full price, including sales tax, before you pay for a local pickup." },
    { property: "og:title", content: "Local Pickup checkout — PullBid Live" }, { property: "og:description", content: "See the full price, including sales tax, before you pay for a local pickup." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

type Started = { orderId: string; clientSecret: string; breakdown: { merchandiseCents: number; protectionFeeCents: number; processingFeeCents: number; taxCents: number; creditCents: number; totalCents: number; taxJurisdiction: string | null } };

function PickupCheckout() {
  useTxLanguage();
  const { listingId } = Route.useParams();
  const { user, loading } = useAuth();
  const start = useServerFn(startPickupCheckoutFn), cancel = useServerFn(cancelPickupCheckoutFn);
  const wallet = useServerFn(getCompensationWalletFn);
  const readStatus = useServerFn(getPickupCheckoutStatus);
  const [status, setStatus] = useState<{ environment: "sandbox" | "live" | null; open: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    readStatus().then((s) => { if (live) setStatus(s); }).catch(() => { if (live) setStatus({ environment: null, open: false }); });
    return () => { live = false; };
  }, [readStatus]);
  const environment = status?.open ? status.environment : null;
  const [formAttempt, setFormAttempt] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stripePromise = useMemo(() => (environment ? checkoutStripeJs(environment).catch(() => null) : null), [environment, formAttempt]);
  const formFailed = usePaymentFormFailed(stripePromise);
  const [credit, setCredit] = useState(0);
  const [useCredit, setUseCredit] = useState(false);
  useEffect(() => {
    if (!user) return;
    let live = true;
    wallet().then((w) => { if (live && w.availableCents > 0) { setCredit(w.availableCents); setUseCredit(w.autoApply); } }).catch(() => { /* no wallet line is shown */ });
    return () => { live = false; };
  }, [user, wallet]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState<Started | null>(null);
  const options = useMemo(() => (started ? { fetchClientSecret: async () => started.clientSecret } : null), [started]);

  async function go() {
    setBusy(true); setError(null);
    try {
      const r = await start({ data: { listingId, policyAccepted: agreed, useCredit: useCredit && credit > 0 } });
      if (r.ok) setStarted({ orderId: r.orderId, clientSecret: r.clientSecret, breakdown: r.breakdown }); else setError(r.error);
    } catch { setError("That didn't go through. No payment was taken. Please try again."); }
    finally { setBusy(false); }
  }
  async function leave() {
    if (!started) return;
    setBusy(true);
    try { await cancel({ data: { orderId: started.orderId } }); } catch { /* the hold ends by itself */ }
    setStarted(null); setBusy(false);
  }
  const b = started?.breakdown;
  return (
    <AppShell>
      <section className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <Link to="/pickup" search={{ tab: "explore" }} className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground"><ArrowLeft className="h-3.5 w-3.5" />{tx("Local Pickup")}</Link>
        <PageTitle icon={MapPin} tone="gold" title={<>{tx("Local Pickup checkout")}</>} subtitle={<>{tx("You see the full price, sales tax included, before you pay.")}</>} />
        {!user ? (
          <EmptyPanel icon={MapPin} title={loading ? tx("Loading…") : tx("Sign in to check out")} actions={loading ? undefined : <Link to="/auth" search={{ returnTo: "/pickup" }} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{tx("Sign in")}</Link>} />
        ) : !status ? (
          <EmptyPanel icon={MapPin} title={tx("Loading…")} />
        ) : !stripePromise ? (
          <EmptyPanel icon={ShieldCheck} tone="gold" title={tx("Local Pickup checkout isn't open yet")} role="status">{tx("Nothing can be charged here until checkout opens.")}</EmptyPanel>
        ) : !started || !b || !options ? (
          <Panel title={tx("Before you pay")}>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>{tx("You and the seller must each have a verified ID. The meeting address is shown only shortly before your appointment, after a live check.")}</li>
              <li>{tx("You inspect the item in person. Your one-time handover code appears only after you press Accept Item, and lasts 15 minutes.")}</li>
              <li>{tx("A 2% Local Pickup Protection fee (up to $10.00) is added. Missing a confirmed appointment can cost 5% of the item price (up to $15.00).")}</li>
              <li>{tx("Sales tax is worked out for the pickup location and shown on the next step, before any payment, together with the card-processing amount.")}</li>
            </ul>
            <label className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>{tx("I have read and accept the Local Pickup rules.")}</span></label>
            {credit > 0 && <label className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} /><span>{tx("Use my Compensation Wallet credit ({{amount}} available). At least $0.50 is always paid by card.", { amount: money(credit) })}</span></label>}
            <div className="mt-4"><PickupIdCheck from="checkout" listingId={listingId} /></div>
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{memberErrorText(error, "That didn't go through. No payment was taken. Please try again.")}</p>}
            <Button className="mt-4" disabled={!agreed || busy} onClick={go}>{busy && <Loader2 className="animate-spin" />}{tx("See my total")}</Button>
          </Panel>
        ) : (
          <>
            {environment === "sandbox" && <p role="status" className="border-b border-border pb-3 text-sm text-muted-foreground">{tx("Test mode — use card 4242 4242 4242 4242. No real money is charged.")}</p>}
            <Panel title={tx("Your total")}>
              <dl className="space-y-1.5 text-sm">
                {([["Item", b.merchandiseCents], ["Local Pickup Protection fee", b.protectionFeeCents], ["Card processing", b.processingFeeCents], ["Shipping (you collect in person)", 0], [`Sales tax${b.taxJurisdiction ? ` (${b.taxJurisdiction})` : ""}`, b.taxCents]] as [string, number][]).map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><dt className="min-w-0 text-muted-foreground">{tx(k.startsWith("Sales tax") ? "Sales tax" : k)}{k.startsWith("Sales tax") && b.taxJurisdiction ? ` (${b.taxJurisdiction})` : ""}</dt><dd className="tabular-nums">{money(v)}</dd></div>))}
                {b.creditCents > 0 && <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><dt className="min-w-0 text-muted-foreground">{tx("Compensation Wallet credit")}</dt><dd className="tabular-nums">-{money(b.creditCents)}</dd></div>}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-border pt-2 font-bold"><dt>{tx(b.creditCents > 0 ? "To pay by card today" : "Total today")}</dt><dd className="tabular-nums">{money(b.totalCents)}</dd></div>
              </dl>
              <Button variant="ghost" size="sm" className="mt-3" disabled={busy} onClick={leave}>{tx("Cancel — I don't want to pay")}</Button>
            </Panel>
            {formFailed ? <PaymentFormProblem onRetry={() => setFormAttempt((a) => a + 1)} /> : <div className="overflow-hidden rounded-xl bg-white"><EmbeddedCheckoutProvider key={formAttempt} stripe={stripePromise} options={options}><EmbeddedCheckout /></EmbeddedCheckoutProvider></div>}
          </>
        )}
      </section>
    </AppShell>
  );
}
