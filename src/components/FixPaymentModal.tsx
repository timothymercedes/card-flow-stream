/**
 * FixPaymentModal — compact payment recovery inside the live show. When the automatic payment for a won auction
 * fails, the buyer retries, picks another saved card or adds a new one here, without leaving the broadcast and
 * without a cart. The server decides every charge; one win is one order and is never charged twice.
 */
import { useRealtimeChannel } from "@/lib/realtime";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Check, Clock, CreditCard, Loader2, Plus, RotateCw, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { retryAuctionCharge } from "@/lib/auctionCharge.functions";
import { listMyPaymentMethods } from "@/lib/buyerPayments.functions";
import { SavePaymentMethodModal } from "@/components/SavePaymentMethodModal";
import { UNPAID_WIN_RULE, unpaidWinDeadline, liveWinPayable } from "@/lib/unpaidWin";
import { cardExpired, distinctCards, timeLeftLabel, winDisplayTitle, type SavedCard } from "@/lib/paymentRecovery";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

export type FailedOrder = {
  id: string;
  title: string;
  amount: number;
  stream_id: string | null;
  /** Why the last attempt failed, when the server said. */
  reason?: string | null;
  showTitle?: string | null;
};

async function bankCheck(orderId: string, clientSecret: string, paymentIntentId: string): Promise<boolean> {
  try {
    const [{ loadStripe }, { getStripePublishableKey }, { confirmLiveCheckoutBankCheck }] = await Promise.all([import("@stripe/stripe-js"), import("@/lib/stripe-connect.functions"), import("@/lib/liveSmartCheckout.functions")]);
    const stripe = await loadStripe((await getStripePublishableKey()).publishableKey);
    if (!stripe) return false;
    const { error, paymentIntent } = await stripe.confirmCardPayment(clientSecret);
    if (error) return false;
    // A direct charge is settled by the payment notice; a Smart Checkout hold is recorded by the server step.
    if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") return true;
    const r = await confirmLiveCheckoutBankCheck({ data: { orderId, paymentIntentId } });
    return r.status === "authorized";
  } catch { return false; }
}

export function FixPaymentModal({
  order, onClose, onResolved,
}: {
  order: FailedOrder | null;
  onClose: () => void;
  onResolved?: () => void;
}) {
  useTxLanguage();
  const retry = useServerFn(retryAuctionCharge);
  const listCards = useServerFn(listMyPaymentMethods);
  const [busy, setBusy] = useState(false);
  const [showSaveCard, setShowSaveCard] = useState(false);
  const [cards, setCards] = useState<SavedCard[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState<{ deadline: string | null; image: string | null; status: string | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const orderId = order?.id ?? null;
  const [show, setShow] = useState<{ status: string; ended_at: string | null } | null>(null);
  const [revision,setRevision] = useState(0);
  useRealtimeChannel({ name: `payment-recovery-show-${order?.stream_id}`, enabled: !!order?.stream_id }, ch => ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_streams', filter: `id=eq.${order?.stream_id}` }, () => setRevision(r => r + 1)));
  const eligible = liveWinPayable(show);

  const loadCards = async (prefer?: string | null) => {
    try {
      const { paymentMethods } = await listCards();
      const list = distinctCards(paymentMethods as unknown as SavedCard[]);
      setCards(list);
      setChosen((cur) => (prefer && list.some((c) => c.id === prefer) ? prefer : cur && list.some((c) => c.id === cur) ? cur : list[0]?.id ?? null));
    } catch { setCards([]); }
  };

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    setShow(null); setDetails(null);
    setReason(order?.reason ?? null);
    void loadCards();
    // The Owner's rule: no clock while the show is live; 3 hours from the moment it ends.
    void supabase.from("orders").select("stream_id,item_image_url,payment_status").eq("id", orderId).maybeSingle()
      .then(async ({ data }) => {
        if (!data) { setDetails(null); return; }
        const row = data as { stream_id: string | null; item_image_url: string | null; payment_status: string | null };
        const show = row.stream_id ? await supabase.from("live_streams").select("status,ended_at").eq("id", row.stream_id).maybeSingle() : null;
        if (cancelled) return;
        setShow(show?.data as { status: string; ended_at: string | null } | null ?? null);
        setDetails({ deadline: unpaidWinDeadline((show?.data as { ended_at: string | null } | null)?.ended_at), image: row.item_image_url, status: row.payment_status });
      }, () => setDetails(null));
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { cancelled = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, revision]);

  const left = useMemo(() => timeLeftLabel(details?.deadline, now), [details?.deadline, now]);
  if (!order) return null;
  const title = winDisplayTitle(order.title, order.showTitle);

  async function pay(cardId: string | null) {
    if (!eligible) { setReason('Payment is only available during the live show. Any payment already processing will be reconciled.'); return; }
    setBusy(true); setReason(null);
    try {
      const res = await retry({ data: { orderId: order!.id, ...(cardId ? { paymentMethodId: cardId } : {}) } });
      if (res.status === "paid" || res.status === "processing" || res.status === "authorized") {
        toast.success(tx(res.status === "authorized" ? "Card hold placed · you can bid again" : res.status === "paid" ? "Payment successful · you're back in!" : "Card charged · confirming payment"));
        onResolved?.();
        onClose();
      } else if (res.status === "requires_action") {
        // The bank's own check is completed right here; the server records the result only if the provider confirms it.
        const done = await bankCheck(order!.id, res.clientSecret, res.paymentIntentId);
        if (done) { toast.success(tx("Card confirmed · you can bid again")); onResolved?.(); onClose(); }
        else setReason(tx("Your bank did not confirm this card. Try again or use a different card."));
      } else {
        setReason(memberErrorText(res.message, "The payment did not go through. Try again or use a different card."));
      }
    } catch (e) {
      setReason(memberErrorText(e, "The payment did not go through. Try again or use a different card."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="fix-payment-title">
        <div data-testid="payment-recovery" className="max-h-[88dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl ring-1 ring-rose-500/30 sm:rounded-2xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 id="fix-payment-title" className="inline-flex items-center gap-2 text-base font-bold"><AlertTriangle className="h-5 w-5 text-rose-400" /> {tx("Payment needed for your win")}</h2>
            <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-muted" aria-label={tx("Close")}><X className="h-4 w-4" /></button>
          </div>

          <div className="mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-muted/50 p-2.5 text-sm">
            {details?.image ? <img src={details.image} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-muted text-lg">🏆</span>}
            <p className="min-w-0 truncate font-bold">{title}</p>
            <p className="shrink-0 font-bold tabular-nums">${Number(order.amount).toFixed(2)}</p>
          </div>

          <p role="alert" data-testid="payment-recovery-reason" className="mb-2 rounded-lg bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {!eligible ? (show ? 'Show ended — no new payment can start. Any processing payment is being reconciled.' : 'Checking whether the show is still active…') : reason ?? tx("The automatic payment did not go through and nothing was charged. Retry, choose another card or add a new one. Only you can see this.")}
          </p>
          {!left && <p data-testid="payment-recovery-rule" className="mb-2 text-[11px] text-muted-foreground">{tx(UNPAID_WIN_RULE)}</p>}
          {left && (
            <p data-testid="payment-recovery-time" className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300">
              <Clock className="h-3 w-3" /> {tx("Time left to pay")}: <span className="tabular-nums">{left}</span>
            </p>
          )}

          {eligible && cards.length > 0 && (
            <fieldset className="mb-3 space-y-1.5">
              <legend className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Pay with")}</legend>
              {cards.map((c) => {
                const expired = cardExpired(c);
                return (
                  <label key={c.id} className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg border px-2.5 py-2 text-sm ${chosen === c.id ? "border-primary bg-primary/10" : "border-white/10"} ${expired ? "opacity-60" : ""}`}>
                    <input type="radio" name="recovery-card" className="sr-only" checked={chosen === c.id} onChange={() => setChosen(c.id)} />
                    <CreditCard className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 truncate">{(c.brand ?? "card").toUpperCase()} •••• {c.last4 ?? ""}{c.exp_month && c.exp_year ? ` · ${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year).slice(-2)}` : ""}{expired ? ` · ${tx("Expired")}` : ""}</span>
                    {chosen === c.id ? <Check className="h-4 w-4 shrink-0 text-primary" /> : c.is_default ? <span className="shrink-0 text-[10px] text-muted-foreground">{tx("Preferred")}</span> : <span />}
                  </label>
                );
              })}
            </fieldset>
          )}

          <div className="sticky bottom-0 flex flex-col gap-2 bg-card pt-1">
            {eligible && cards.length > 0 && (
              <button type="button" disabled={busy || !chosen} onClick={() => pay(chosen)} data-testid="payment-recovery-retry"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />} {tx("Retry Payment")}
              </button>
            )}
            <button type="button" disabled={busy || !eligible} onClick={() => setShowSaveCard(true)} data-testid="payment-recovery-add"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2.5 text-sm font-bold hover:bg-muted disabled:opacity-50">
              <Plus className="h-4 w-4" /> {tx("Add New Card")}
            </button>
            <p className="text-center text-[11px] text-muted-foreground">{tx("Your win is kept while the payment time runs. It also appears under Payment Required in My Orders.")}</p>
          </div>
        </div>
      </div>

      <SavePaymentMethodModal
        open={showSaveCard && eligible}
        onClose={() => setShowSaveCard(false)}
        onSaved={(rowId) => {
          setShowSaveCard(false);
          // The new card is selected and tried at once; the server refuses a second charge for a paid win.
          void loadCards(rowId).then(() => pay(rowId));
        }}
      />
    </>
  );
}
