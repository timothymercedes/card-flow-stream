/**
 * SavePaymentMethodModal — a compact card form (number, expiry, security code, ZIP on one line) that saves a card
 * for automatic auction payments. Card only: no wallet or account sign-up fields, because a live win needs a card
 * that can be authorized immediately without the buyer present. The card never touches our servers.
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { toast } from "sonner";
import { X, CreditCard, ShieldCheck, Loader2 } from "lucide-react";
import { createSetupIntent, syncSetupIntentResult } from "@/lib/buyerPayments.functions";
import { getStripePublishableKey } from "@/lib/stripe-connect.functions";
import { cardDeclineReason } from "@/lib/cardDecline";
import { useAuth } from "@/hooks/useAuth";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

let _stripePromise: Promise<Stripe | null> | null = null;
async function getStripeJs() {
  if (!_stripePromise) {
    _stripePromise = (async () => {
      try {
        const { publishableKey } = await getStripePublishableKey();
        return loadStripe(publishableKey);
      } catch (e) {
        console.error("getStripePublishableKey failed", e);
        _stripePromise = null;
        return null;
      }
    })();
  }
  return _stripePromise;
}

function CardForm({ clientSecret, preferred, onSuccess, onClose }: { clientSecret: string; preferred: boolean; onSuccess: (rowId: string | null) => void; onClose: () => void }) {
  useTxLanguage();
  const stripe = useStripe();
  const elements = useElements();
  const { user, profile } = useAuth();
  const sync = useServerFn(syncSetupIntentResult);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [makeDefault, setMakeDefault] = useState(preferred);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const card = elements?.getElement(CardElement);
    if (!stripe || !card) return;
    setSubmitting(true); setProblem(null);
    try {
      // Billing details already on the account are sent for the buyer; nothing extra is asked.
      const name = String((profile as { full_name?: string | null } | null)?.full_name ?? "").trim(), email = String(user?.email ?? "").trim();
      const { error, setupIntent } = await stripe.confirmCardSetup(clientSecret, {
        payment_method: { card, billing_details: { ...(name ? { name } : {}), ...(email ? { email } : {}) } },
      });
      if (error) { setProblem(tx(cardDeclineReason(error) ?? "The card could not be saved. Check the details and try again.")); return; }
      const pmId = typeof setupIntent?.payment_method === "string" ? setupIntent.payment_method : setupIntent?.payment_method?.id;
      if (!pmId) { setProblem(tx("Card not saved — please try again")); return; }
      const saved = await sync({ data: { paymentMethodId: pmId, makeDefault } });
      toast.success(tx("Card saved · you can bid now"));
      onSuccess(saved.paymentMethod?.id ?? null);
    } catch (err) {
      setProblem(memberErrorText(err, "The card could not be saved. Check the details and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="rounded-lg border border-white/15 bg-background px-3 py-3">
        <CardElement
          onChange={(ev) => { setComplete(ev.complete); setProblem(ev.error ? tx(cardDeclineReason(ev.error) ?? "Check the card details.") : null); }}
          options={{ disableLink: true, style: { base: { fontSize: "16px", color: "#f5f5f5", iconColor: "#d4af37", "::placeholder": { color: "#8a8a8a" } }, invalid: { color: "#fda4af", iconColor: "#fda4af" } } }}
        />
      </div>
      {problem && <p role="alert" data-testid="card-problem" className="rounded-lg bg-rose-500/10 p-2.5 text-xs text-rose-300">{problem}</p>}
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={makeDefault} onChange={(ev) => setMakeDefault(ev.target.checked)} />
        <span>{tx("Use this card for my automatic auction payments")}</span>
      </label>
      <p className="flex items-start gap-2 text-[11px] text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span>{tx("Stored securely with our payment processor, never on our servers. By saving, you authorize PullBid Live to charge this card automatically when you win an auction.")}</span>
      </p>
      <div className="sticky bottom-0 flex gap-2 bg-card pt-1">
        <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-white/10 px-3 py-2.5 text-sm font-bold hover:bg-muted">{tx("Cancel")}</button>
        <button type="submit" disabled={!stripe || submitting || !complete} className="flex-1 rounded-lg bg-primary px-3 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
          {submitting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : tx("Save card")}
        </button>
      </div>
    </form>
  );
}

export function SavePaymentMethodModal({
  open, onClose, onSaved, preferred = true,
}: { open: boolean; onClose: () => void; onSaved?: (rowId: string | null) => void; preferred?: boolean }) {
  useTxLanguage();
  const create = useServerFn(createSetupIntent);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [stripeJs, setStripeJs] = useState<Stripe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setClientSecret(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [{ clientSecret: cs }, s] = await Promise.all([create(), getStripeJs()]);
        if (cancelled) return;
        if (!s || !cs) { setError("Payments are not configured yet."); return; }
        setStripeJs(s);
        setClientSecret(cs);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not start card setup");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, create]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[220] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="save-card-title">
      <div data-testid="save-card" className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl ring-1 ring-white/10 sm:rounded-2xl">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="save-card-title" className="inline-flex items-center gap-2 text-base font-bold"><CreditCard className="h-5 w-5 text-primary" /> {tx("Add a card")}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-muted" aria-label={tx("Close")}><X className="h-4 w-4" /></button>
        </div>
        {loading && <div className="flex items-center justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
        {error && (
          <div className="space-y-3">
            <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-xs text-rose-300">{memberErrorText(error, "Could not start card setup")}</p>
            <button type="button" onClick={onClose} className="w-full rounded-lg border border-white/10 px-3 py-2.5 text-sm font-bold hover:bg-muted">{tx("Cancel")}</button>
          </div>
        )}
        {!loading && !error && clientSecret && stripeJs && (
          <Elements stripe={stripeJs}>
            <CardForm clientSecret={clientSecret} preferred={preferred} onSuccess={(rowId) => { onSaved?.(rowId); onClose(); }} onClose={onClose} />
          </Elements>
        )}
      </div>
    </div>
  );
}
