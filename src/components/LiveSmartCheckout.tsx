/**
 * Live Smart Checkout on the show page. Buyer: informed consent before the first bid, then a private running balance
 * of authorized wins with each hold's state and a Fix button for a declined win. Host: a private payment status list.
 * Nothing here decides anything: the server holds, captures and blocks; this only shows it.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, ChevronUp, CreditCard, Loader2, ShieldCheck, X } from "lucide-react";
import { acceptLiveCheckout, getHostLiveCheckout, getMyLiveCheckout } from "@/lib/liveSmartCheckout.functions";
import { previewBuyerFee } from "@/lib/buyerFeePreview.functions";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { useBuyerFeeLabel } from "@/hooks/useBuyerFeeLabel";
import { buyerFeeLineName } from "@/lib/buyerFeeLabel";

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const STATE_LABEL: Record<string, string> = { pending: "Authorizing", authorized: "Authorized", declined: "Declined", captured: "Paid", excluded: "Released unpaid", released: "Released" };

export function useLiveSmartCheckout(streamId: string | undefined, userId: string | undefined, isSeller: boolean) {
  const load = useServerFn(getMyLiveCheckout);
  const client = useQueryClient();
  const [consentOpen, setConsentOpen] = useState(false);
  const key = ["live-smart-checkout", streamId, userId];
  const q = useQuery({ queryKey: key, enabled: !!streamId && !!userId && !isSeller, refetchInterval: 6000, queryFn: () => load({ data: { streamId: streamId! } }) });
  const view = q.data;
  return {
    view, consentOpen, setConsentOpen,
    refresh: () => client.invalidateQueries({ queryKey: key }),
    /** True when the buyer must review and accept before a bid can be placed. Opens the window. */
    blockForConsent(): boolean {
      if (view?.on && view.consented === false) { setConsentOpen(true); return true; }
      return false;
    },
  };
}
type Hook = ReturnType<typeof useLiveSmartCheckout>;

export function LiveSmartCheckoutBuyer({ streamId, smart, onFix, onAddCard }: { streamId: string; smart: Hook; onFix: (o: { id: string; title: string; amount: number; stream_id: string | null }) => void; onAddCard: () => void }) {
  useTxLanguage();
  const feeLabel = useBuyerFeeLabel();
  const accept = useServerFn(acceptLiveCheckout);
  const preview = useServerFn(previewBuyerFee);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const view = smart.view;
  const estimate = useQuery({ queryKey: ["live-smart-estimate", streamId], enabled: smart.consentOpen, queryFn: () => preview({ data: { streamId } }) });
  if (!view?.on) return null;

  async function agree() {
    setBusy(true);
    try {
      const r = await accept({ data: { streamId, agreed: true } });
      if (!r.ok) return void toast.error(memberErrorText(r.message, "Could not save your consent"));
      toast.success(tx("Smart Checkout accepted. You can bid now."));
      smart.setConsentOpen(false); await smart.refresh();
    } catch (e) { toast.error(memberErrorText(e, "Could not save your consent")); }
    finally { setBusy(false); }
  }

  const e = estimate.data;
  return (
    <>
      {view.consented === false && (
        <button type="button" onClick={() => smart.setConsentOpen(true)} data-testid="smart-checkout-review"
          className="fixed bottom-24 left-4 z-[170] inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-2xl">
          <ShieldCheck className="h-4 w-4" /> {tx("Review Smart Checkout to bid")}
        </button>
      )}
      {view.consented && (view.items.length > 0 || view.needsFix.length > 0) && (
        <div data-testid="smart-checkout-balance" className="fixed bottom-24 left-4 z-[170] w-[min(92vw,22rem)] rounded-2xl bg-card/95 p-3 text-sm shadow-2xl ring-1 ring-white/10 backdrop-blur">
          <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 font-bold" aria-expanded={open}>
            <span className="inline-flex items-center gap-2"><CreditCard className="h-4 w-4" /> {tx("Authorized on your card")}: <span className="tabular-nums">{usd(view.balance.totalCents)}</span> · {view.balance.items}</span>
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
          {view.needsFix.length > 0 && (
            <div className="mt-2 rounded-lg bg-rose-500/15 p-2 text-xs">
              <p className="inline-flex items-center gap-1 font-bold text-rose-300"><AlertTriangle className="h-3.5 w-3.5" /> {tx("A card hold was declined. Bidding is paused until it is fixed.")}</p>
              {view.needsFix.map((f: { orderId: string; title: string | null }) => {
                const it = view.items.find((i: { order_id: string }) => i.order_id === f.orderId);
                return (
                  <button key={f.orderId} type="button" onClick={() => onFix({ id: f.orderId, title: f.title ?? "", amount: ((it?.item_cents ?? 0) + (it?.shipping_cents ?? 0)) / 100, stream_id: streamId })}
                    className="mt-1 block w-full rounded-md bg-rose-600 px-2 py-1.5 text-left font-bold text-white">{tx("Fix payment")} · {f.title}</button>
                );
              })}
            </div>
          )}
          {open && (
            <div className="mt-2 space-y-2 text-xs">
              <ul className="max-h-40 space-y-1 overflow-y-auto">
                {view.items.map((i: { order_id: string; title: string | null; state: string; total_cents: number; final_total_cents: number | null; item_cents: number }) => (
                  <li key={i.order_id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{i.title}</span>
                    <span className="shrink-0 tabular-nums">{usd(i.final_total_cents ?? (i.total_cents || i.item_cents))} · {tx(STATE_LABEL[i.state] ?? i.state)}</span>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-white/10 pt-2 tabular-nums">
                <dt>{tx("Winning prices")}</dt><dd>{usd(view.balance.bidsCents)}</dd>
                <dt>{tx("Shipping")}</dt><dd>{usd(view.balance.shippingCents)}</dd>
                <dt>{tx("Sales tax")}</dt><dd>{usd(view.balance.taxCents)}</dd>
                {view.balance.processingCents > 0 && (<><dt>{tx(buyerFeeLineName(feeLabel))}</dt><dd>{usd(view.balance.processingCents)}</dd></>)}
                <dt className="font-bold">{tx("Total authorized")}</dt><dd className="font-bold">{usd(view.balance.totalCents)}</dd>
              </dl>
              <p className="text-muted-foreground">
                {view.holds.length > 1 || view.separateHolds
                  ? tx("Your card shows a separate hold for each win. They are captured when the show ends; any unused part is released.")
                  : tx("Captured when the show ends; any unused part is released.")}
              </p>
            </div>
          )}
        </div>
      )}
      {view.consented && view.receipt && (
        <div data-testid="smart-checkout-receipt" className="fixed bottom-24 right-4 z-[170] w-[min(92vw,22rem)] rounded-2xl bg-card/95 p-3 text-xs shadow-2xl ring-1 ring-white/10 backdrop-blur">
          <p className="mb-1 text-sm font-bold">{tx("Your show receipt")}</p>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 tabular-nums">
            {view.receipt.lines.map((l: { title: string; cents: number }, n: number) => (<div key={n} className="contents"><dt className="min-w-0 truncate">{l.title}</dt><dd>{usd(l.cents)}</dd></div>))}
            <dt>{tx("Shipping")}</dt><dd>{usd(view.receipt.shippingCents)}</dd>
            <dt>{tx("Sales tax")}</dt><dd>{usd(view.receipt.taxCents)}</dd>
            {view.receipt.processingCents > 0 && (<><dt>{tx(buyerFeeLineName(feeLabel))}</dt><dd>{usd(view.receipt.processingCents)}</dd></>)}
            <dt className="font-bold">{tx("Total charged")}</dt><dd className="font-bold">{usd(view.receipt.totalCents)}</dd>
          </dl>
          {view.receipt.charges.length > 1 && <p className="mt-1 text-muted-foreground">{tx("Charged as separate card charges, one per win:")} {view.receipt.charges.map((c: number) => usd(c)).join(" + ")}</p>}
        </div>
      )}
      {smart.consentOpen && view.consented === false && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="smart-checkout-title">
          <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl ring-1 ring-white/10">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="smart-checkout-title" className="inline-flex items-center gap-2 text-base font-bold"><ShieldCheck className="h-5 w-5 text-primary" /> {tx("Smart Checkout")}</h2>
              <button type="button" onClick={() => smart.setConsentOpen(false)} className="rounded-full p-1.5 hover:bg-muted" aria-label={tx("Close")}><X className="h-4 w-4" /></button>
            </div>
            {view.card ? (
              <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs"><CreditCard className="h-3 w-3" /> {(view.card.brand ?? "card").toUpperCase()} •••• {view.card.last4 ?? ""}</p>
            ) : (
              <button type="button" onClick={onAddCard} className="mb-3 rounded-lg border border-white/10 px-3 py-2 text-sm font-bold">{tx("Save a card first")}</button>
            )}
            <div className="mb-3 rounded-lg bg-muted/50 p-3 text-xs">
              <p className="mb-1 font-bold">{tx("Estimated price if you win at the current bid")}</p>
              {estimate.isLoading || !e ? <Loader2 className="h-4 w-4 animate-spin" /> : (
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 tabular-nums">
                  <dt>{tx("Winning price")}</dt><dd>{usd(e.itemCents)}</dd>
                  <dt>{tx("Shipping")}</dt><dd>{usd(e.shippingCents)}</dd>
                  <dt>{tx("Sales tax")}</dt><dd>{usd(e.taxCents)}</dd>
                  <dt>{tx("Card processing fee (credit cards where permitted; otherwise none)")}</dt><dd>{usd(e.buyerProcessingFee)}</dd>
                  <dt className="font-bold">{tx("Estimated total")}</dt><dd className="font-bold">{usd(e.buyerTotal + e.shippingCents + e.taxCents)}</dd>
                </dl>
              )}
              <p className="mt-1 text-muted-foreground">{tx("No buyer platform fee. Each bid shows its own estimate; shipping is charged once per show.")}</p>
            </div>
            <p className="mb-3 max-h-32 overflow-y-auto text-xs text-muted-foreground" data-testid="smart-checkout-consent-text">{tx(view.consentText)}</p>
            <label className="mb-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={agreed} onChange={(ev) => setAgreed(ev.target.checked)} className="mt-0.5" />
              <span>{tx("I have read this and authorize these card holds for this show.")}</span>
            </label>
            <button type="button" disabled={!agreed || busy || !view.card} onClick={agree}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} {tx("Accept and start bidding")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Host only, shown inside the host's own tools. Buyers and chat never see this. */
export function LiveSmartCheckoutHost({ streamId }: { streamId: string }) {
  useTxLanguage();
  const load = useServerFn(getHostLiveCheckout);
  const q = useQuery({ queryKey: ["live-smart-checkout-host", streamId], refetchInterval: 8000, queryFn: () => load({ data: { streamId } }) });
  if (!q.data?.on || q.data.buyers.length === 0) return null;
  return (
    <section data-testid="smart-checkout-host" className="rounded-xl bg-card p-3 text-xs ring-1 ring-white/10">
      <h3 className="mb-1 text-sm font-bold">{tx("Buyer payments (private to you)")}</h3>
      <ul className="space-y-1">
        {q.data.buyers.map((b) => (
          <li key={b.username} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <span className="min-w-0 truncate">@{b.username}</span>
            <span className="shrink-0 tabular-nums">
              {b.authorized} {tx("authorized")} · {b.paid} {tx("paid")}
              {b.needsAttention > 0 && <span className="ml-1 rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">{b.needsAttention} {tx("needs buyer")}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-muted-foreground">{tx("Only the buyer can fix a declined card. Unpaid wins are released when the show ends.")}</p>
    </section>
  );
}
