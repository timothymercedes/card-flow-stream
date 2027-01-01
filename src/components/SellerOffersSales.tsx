import { PagedRecords } from '@/components/admin/ManagementKit';
import { StorageImage } from '@/components/StorageMedia';
import { ScrollStrip } from "@/components/ScrollStrip";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BellRing, Check, Clock, Loader2, RefreshCw, Repeat2, RotateCcw, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AcceptedOfferCard, NegotiationCard } from "@/components/NegotiationCard";
import { ProceedsEstimate } from "@/components/seller/ProceedsEstimate";
import { OfferHistory } from "@/components/OfferHistory";
import { counterCheck, type OfferLength } from "@/lib/listingCounter";
import { OfferDurationPicker } from "@/components/OfferDurationPicker";
import { sellerCounterOffer } from "@/lib/listingCounter.functions";
import { SellerOffersInbox } from "@/components/SellerOffersInbox";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { SALES_TABS, tabCounts, type SalesRow, type SalesTab } from "@/lib/sellerSales";
import { getSellerSales, sellerAcceptOffer, sellerCancelUnpaidSale, sellerDeclineOffer, sellerRemindBuyer, sellerRepostItem, sellerRepostRefundedUnit } from "@/lib/sellerSales.functions";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

const money = (c: number | null) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const PAYMENT: Record<string, string> = { awaiting_payment: "Awaiting payment", paid: "Paid", cancelled: "Cancelled", failed: "Payment failed", processing: "Processing", refunded: "Refunded", partial_refund: "Partly refunded" };
const EMPTY: Record<SalesTab, string> = {
  incoming: "No offers are waiting for your answer.", awaiting_payment: "No sales are waiting for payment.",
  completed: "No completed sales in this period.", declined: "No declined offers.", cancelled: "No cancelled orders.", expired: "No expired offers.",
  repost: "No items are waiting to be reposted. An item appears here after you cancel its unpaid sale, or after a paid order is cancelled and refunded before shipping.",
};

/** Seller Hub: every offer and sale in one place, with the actions a seller may take. Notifications are a copy of this, not the source. */
export function SellerOffersSales({ sellerId, focusOfferId }: { sellerId: string; focusOfferId?: string | null }) {
  useTxLanguage();
  const load = useServerFn(getSellerSales);
  const accept = useServerFn(sellerAcceptOffer), decline = useServerFn(sellerDeclineOffer), remind = useServerFn(sellerRemindBuyer);
  const cancel = useServerFn(sellerCancelUnpaidSale), repost = useServerFn(sellerRepostItem), repostRefunded = useServerFn(sellerRepostRefundedUnit), counter = useServerFn(sellerCounterOffer);
  const [counterFor, setCounterFor] = useState<SalesRow | null>(null);
  const [counterText, setCounterText] = useState("");
  const [counterHours, setCounterHours] = useState<OfferLength>(24);
  const counterState = counterFor ? counterCheck(counterFor.offeredCents ?? 0, counterText) : null;
  const [rows, setRows] = useState<SalesRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<SalesTab>("incoming");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<SalesRow | null>(null);

  const refresh = useCallback(async () => {
    try { const r = await load(); setRows(r.rows); setFailed(r.failed); } catch { setFailed(true); setRows((prev) => prev ?? []); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  useRealtimeTable({ name: `seller-sales-offers-${sellerId}`, table: "offers", filter: `seller_id=eq.${sellerId}`, debounceMs: 400 }, () => { void refresh(); });
  useRealtimeTable({ name: `seller-sales-orders-${sellerId}`, table: "orders", filter: `seller_id=eq.${sellerId}`, debounceMs: 400 }, () => { void refresh(); });
  // Pay-by times pass while the screen is open, so the allowed actions are rechecked each minute.
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60_000); return () => clearInterval(t); }, [refresh]);

  const counts = useMemo(() => tabCounts(rows ?? []), [rows]);
  useEffect(() => { const found = rows?.find(r => r.offerId === focusOfferId || r.orderId === focusOfferId); if (found) setTab(found.tab); }, [rows, focusOfferId]);
  const shown = (rows ?? []).filter((r) => focusOfferId ? r.offerId === focusOfferId || r.orderId === focusOfferId : r.tab === tab);

  async function run(key: string, action: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(key);
    try { const r = await action(); if (r.ok) toast.success(tx(r.message)); else toast.error(memberErrorText(r.message)); }
    catch { toast.error(tx("That did not go through. Nothing was changed; please try again.")); }
    finally { setBusy(null); void refresh(); }
  }

  return (
    <section aria-label={tx("Offers and sales")} data-testid="seller-offers-sales" className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold">{tx("Offers & Sales")}</h2>
          <p className="text-xs text-muted-foreground">{tx("Answer offers, follow payments and repost items here. You do not need to wait for a notification.")}</p>
        </div>
        <button type="button" onClick={() => void refresh()} aria-label={tx("Refresh offers and sales")} className="shrink-0 rounded-full bg-muted p-2"><RefreshCw className="h-4 w-4" /></button>
      </div>

      <ScrollStrip label="Offers and sales sections"><div role="tablist" aria-label={tx("Offers and sales sections")} className="flex gap-2">
        {SALES_TABS.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${tab === t.key ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
            {tx(t.label)}{rows ? <span className="ml-1 tabular-nums opacity-80">{counts[t.key]}</span> : null}
          </button>
        ))}
      </div></ScrollStrip>

      {failed && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{tx("Offers and sales could not be loaded. Nothing here should be read as \"none\"; please refresh.")}</p>}

      {rows === null ? <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={tx("Loading")} /></div>
        : shown.length === 0 && !failed ? <p className="rounded-xl bg-card p-6 text-center text-sm text-muted-foreground">{tx(EMPTY[tab])}</p>
        : (
          <ul className="space-y-2">
            <PagedRecords rows={shown} as="li" label="offers">{(page) => page.map((r) => (
              <li key={r.key} data-testid="seller-sales-row" className="pb-panel p-3">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  {r.imageUrl ? <StorageImage src={r.imageUrl} alt="" loading="lazy" className="h-14 w-14 rounded-lg object-cover" /> : <span className="h-14 w-14 rounded-lg bg-muted" />}
                  <div className="min-w-0">
                    {r.listingId ? <Link to="/market/$id" params={{ id: r.listingId }} className="block truncate text-sm font-bold underline-offset-2 hover:underline">{r.title}</Link> : <p className="truncate text-sm font-bold">{r.title}</p>}
                    <p className="truncate text-xs text-muted-foreground">{r.buyerName ? <>{tx("Buyer")} <span className="font-semibold text-foreground">@{r.buyerName}</span> · </> : null}{when(r.createdAt)}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-4">
                      <div><dt className="text-muted-foreground">{tx("Listed price")}</dt><dd className="font-semibold">{money(r.listedCents)}</dd></div>
                      {r.offeredCents != null && <div><dt className="text-muted-foreground">{tx("Offered")}</dt><dd className="font-semibold">{money(r.offeredCents)}</dd></div>}
                      {r.acceptedCents != null && <div><dt className="text-muted-foreground">{tx("Accepted price")}</dt><dd className="font-bold text-primary">{money(r.acceptedCents)}</dd></div>}
                      {r.paidItemCents != null && r.acceptedCents == null && <div><dt className="text-muted-foreground">{tx("Sold for")}</dt><dd className="font-bold text-primary">{money(r.paidItemCents)}</dd></div>}
                      {r.paymentStatus && <div><dt className="text-muted-foreground">{tx("Payment")}</dt><dd className="font-semibold">{tx(PAYMENT[r.paymentStatus] ?? r.paymentStatus)}</dd></div>}
                      {r.acceptedAt && <div><dt className="text-muted-foreground">{tx("Accepted")}</dt><dd>{when(r.acceptedAt)}</dd></div>}
                      {r.payBy && <div><dt className="text-muted-foreground">{tx("Pay by")}</dt><dd className="flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400"><Clock className="h-3 w-3" />{when(r.payBy)}</dd></div>}
                      {r.paidAt && <div><dt className="text-muted-foreground">{tx("Paid")}</dt><dd>{when(r.paidAt)}</dd></div>}
                      {r.counterCents != null && <div><dt className="text-muted-foreground">{tx("Your counteroffer")}</dt><dd className="font-bold text-primary">{money(r.counterCents)}</dd></div>}
                    </dl>
                  </div>
                </div>

                {r.tab === "incoming" && r.offerId && r.offerExpiresAt && (
                  <NegotiationCard offerId={r.offerId} viewer="seller" status={r.awaitingBuyer ? "countered" : "pending"} listedCents={r.listedCents} offeredCents={r.offeredCents} counterCents={r.counterCents}
                    deadline={r.offerExpiresAt} version={`${r.awaitingBuyer}-${r.offeredCents}-${r.counterCents ?? 0}`} onExpire={() => void refresh()} />
                )}
                {r.tab === "incoming" && r.offerId && !r.awaitingBuyer && <ProceedsEstimate priceCents={r.offeredCents} />}
                {r.tab === "awaiting_payment" && r.offerId && r.payBy && (
                  <AcceptedOfferCard viewer="seller" offerId={r.offerId} listedCents={r.listedCents} agreedCents={r.acceptedCents} payBy={r.payBy} onExpire={() => void refresh()} />
                )}
                {(r.tab === "incoming" || r.tab === "awaiting_payment" || r.tab === "repost") && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.tab === "incoming" && r.offerId && <>
                      <button type="button" disabled={!r.canAccept || busy === r.key} onClick={() => run(r.key, () => accept({ data: { offerId: r.offerId! } }))} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"><Check className="h-3.5 w-3.5" />{tx("Accept")}</button>
                      <button type="button" disabled={busy === r.key} onClick={() => run(r.key, () => decline({ data: { offerId: r.offerId! } }))} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50"><X className="h-3.5 w-3.5" />{tx(r.awaitingBuyer ? "Withdraw and decline" : "Decline")}</button>
                      {r.awaitingBuyer
                        ? <span className="inline-flex min-h-9 items-center rounded-lg bg-muted px-3 text-xs font-semibold text-muted-foreground">{tx("Waiting for the buyer's answer")}</span>
                        : <button type="button" disabled={!r.canCounter || busy === r.key} onClick={() => { setCounterText(""); setCounterHours(24); setCounterFor(r); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50"><Repeat2 className="h-3.5 w-3.5" />{tx("Counteroffer")}</button>}
                    </>}
                    {r.tab === "awaiting_payment" && r.orderId && <>
                      <button type="button" disabled={!r.canRemind || busy === r.key} onClick={() => run(r.key, () => remind({ data: { orderId: r.orderId! } }))} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-bold disabled:opacity-50"><BellRing className="h-3.5 w-3.5" />{tx(r.canRemind ? "Send payment reminder" : "Reminder sent or not due")}</button>
                      <button type="button" disabled={!r.canCancel || busy === r.key} onClick={() => setConfirm(r)} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-destructive px-3 text-xs font-bold text-destructive-foreground disabled:opacity-50">{tx("Review and cancel unpaid sale")}</button>
                    </>}
                    {r.tab === "repost" && r.listingId && (
                      <button type="button" disabled={!r.canRepost || busy === r.key} onClick={() => run(r.key, () => r.orderId ? repostRefunded({ data: { orderId: r.orderId } }) : repost({ data: { listingId: r.listingId! } }))} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" />{tx("Repost item")}</button>
                    )}
                  </div>
                )}
                {r.cancelNote && <p className="mt-2 text-[11px] text-muted-foreground">{tx(r.cancelNote)}</p>}
                {r.offerId && <OfferHistory offerId={r.offerId} viewer="seller" defaultOpen={r.tab === "incoming"} />}
                {r.tab === "repost" && <p className="mt-2 text-[11px] text-muted-foreground">{r.orderId ? tx("Cancelled and refunded before shipping, so this unit is still with you. It is not on sale. Reposting adds it back to the same listing's stock; nothing goes back on sale until you choose.") : tx("Not on sale. Reposting puts back the same listing with its original price, photos, description, condition, shipping and selling options.")}</p>}
              </li>
            ))}</PagedRecords>
          </ul>
        )}

      {tab === "incoming" && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-muted-foreground">{tx("Live show offers")}</h3>
          <SellerOffersInbox />
        </div>
      )}

      {confirm && (
        <div role="dialog" aria-modal="true" aria-label={tx("Cancel unpaid sale")} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setConfirm(null)}>
          <div className="w-full max-w-md rounded-t-2xl bg-card p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold">{tx("Cancel this unpaid sale?")}</h3>
            <p className="mt-1 truncate text-sm font-semibold">{confirm.title}</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-muted-foreground">{tx("Buyer")}</dt><dd className="font-semibold">{confirm.buyerName ? `@${confirm.buyerName}` : "—"}</dd></div>
              <div><dt className="text-muted-foreground">{tx("Price")}</dt><dd className="font-semibold">{money(confirm.acceptedCents ?? confirm.listedCents)}</dd></div>
              <div><dt className="text-muted-foreground">{tx("Payment")}</dt><dd className="font-semibold">{tx("Not paid")}</dd></div>
              <div><dt className="text-muted-foreground">{tx("Was due")}</dt><dd className="font-semibold">{when(confirm.payBy)}</dd></div>
            </dl>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>{tx("We first check that no payment exists or is in progress. If one does, nothing is cancelled.")}</li>
              <li>{tx("The buyer's unpaid cart item is removed and the buyer is told.")}</li>
              <li>{tx("The item is not put back on sale. It moves to Eligible Items to Repost, and you choose when to repost it.")}</li>
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirm(null)} className="min-h-10 rounded-lg border border-border text-sm font-bold">{tx("Keep sale")}</button>
              <button type="button" disabled={busy === confirm.key} onClick={() => { const r = confirm; setConfirm(null); void run(r.key, () => cancel({ data: { orderId: r.orderId! } })).then(() => setTab("repost")); }} className="min-h-10 rounded-lg bg-destructive text-sm font-bold text-destructive-foreground disabled:opacity-50">{tx("Confirm cancellation")}</button>
            </div>
          </div>
        </div>
      )}
      <Dialog open={!!counterFor} onOpenChange={(o) => { if (!o && busy === null) setCounterFor(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">{tx("Send a counteroffer")}</DialogTitle>
            <DialogDescription className="truncate">{counterFor?.title}</DialogDescription>
          </DialogHeader>
          {counterFor && (
            <form className="space-y-3" onSubmit={(e) => {
              e.preventDefault();
              if (!counterState?.ok) return;
              const r = counterFor, cents = counterState.cents;
              void run(r.key, () => counter({ data: { offerId: r.offerId!, cents, hours: counterHours } })).then(() => setCounterFor(null));
            }}>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div><dt className="text-muted-foreground">{tx("Buyer's offer")}</dt><dd className="font-semibold">{money(counterFor.offeredCents)}</dd></div>
                <div><dt className="text-muted-foreground">{tx("Listed price")}</dt><dd className="font-semibold">{money(counterFor.listedCents)}</dd></div>
              </dl>
              <div>
                <Label htmlFor="seller-counter-price">{tx("Your price (USD)")}</Label>
                <Input id="seller-counter-price" inputMode="decimal" autoComplete="off" placeholder="0.00" value={counterText} onChange={(e) => setCounterText(e.target.value)} aria-describedby="seller-counter-help" />
                <p id="seller-counter-help" className={`mt-1 text-[11px] ${counterText && counterState && !counterState.ok ? "text-destructive" : "text-muted-foreground"}`}>
                  {counterText && counterState && !counterState.ok ? memberErrorText(counterState.message) : tx("Must be higher than the buyer's offer.")}
                </p>
              </div>
              {counterState?.ok && <ProceedsEstimate priceCents={counterState.cents} label={tx("If the buyer accepts {{price}}", { price: money(counterState.cents) })} />}
              <OfferDurationPicker value={counterHours} onChange={setCounterHours} disabled={busy !== null} />
              <ul className="list-disc space-y-1 pl-5 text-[11px] text-muted-foreground">
                <li>{tx("Each counteroffer starts a fresh window with the length you choose.")}</li>
                <li>{tx("After it the buyer may counteroffer up to three times; you can answer each one.")}</li>
                <li>{tx("If the buyer accepts, the item is held for them right away and they have 3 hours to pay. You do not need to accept again.")}</li>
                <li>{tx("Until the buyer answers you can withdraw by declining the offer.")}</li>
              </ul>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setCounterFor(null)}>{tx("Cancel")}</Button>
                <Button type="submit" disabled={!counterState?.ok || busy !== null}>{busy === counterFor.key ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" />{tx("Sending…")}</> : tx("Send counteroffer")}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
