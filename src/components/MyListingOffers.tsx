import { StorageImage } from '@/components/StorageMedia';
import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowRight, Check, Loader2, Repeat2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OfferHistory } from "@/components/OfferHistory";
import { AcceptedOfferCard, NegotiationCard } from "@/components/NegotiationCard";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { useHashHighlight } from "@/hooks/useHashHighlight";
import { buyerAnswerCounter, buyerCounterOffer, getMyListingOffers } from "@/lib/listingCounter.functions";
import { cancelAcceptedOffer } from "@/lib/acceptedOfferCheckout.functions";
import { buyerCounterCheck, type BuyerOfferRow, type BuyerOfferState, type OfferLength } from "@/lib/listingCounter";
import { OfferDurationPicker } from "@/components/OfferDurationPicker";
import { tx } from "@/lib/phase2Text";

const money = (c: number | null) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
const STATE: Record<BuyerOfferState, string> = {
  waiting_seller: tx("Waiting for the seller"), counter: tx("Seller sent a counteroffer"), accepted: tx("Accepted — waiting for your payment"), paid: tx("Paid"),
  declined: tx("Declined"), expired: tx("Expired"), cancelled: tx("Cancelled"),
};

/** A buyer's own Marketplace offers: answer a seller's counteroffer, see the time left, pay an accepted one. */
export function MyListingOffers({ buyerId, view = "all" }: { buyerId: string; view?: "all" | "active" | "history" }) {
  const load = useServerFn(getMyListingOffers), answer = useServerFn(buyerAnswerCounter);
  const [rows, setRows] = useState<BuyerOfferRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const counter = useServerFn(buyerCounterOffer);
  const cancelAccepted = useServerFn(cancelAcceptedOffer);
  async function cancelOffer(r: BuyerOfferRow) {
    if (!window.confirm(tx("Cancel this accepted offer? You will not be charged and the item goes back on sale."))) return;
    setBusy(r.offerId);
    try { const res = await cancelAccepted({ data: { listingId: r.listingId } }); if (res.ok) toast.success(res.message); else toast.error(res.message); }
    catch { toast.error(tx("That did not go through. Nothing was changed and you were not charged.")); }
    finally { setBusy(null); void refresh(); }
  }
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterText, setCounterText] = useState("");
  const [counterHours, setCounterHours] = useState<OfferLength>(24);
  async function sendCounter(r: BuyerOfferRow, cents: number) {
    setBusy(r.offerId);
    try {
      const res = await counter({ data: { offerId: r.offerId, cents, hours: counterHours } });
      if (res.ok) { toast.success(res.message); setCounterFor(null); } else toast.error(res.message);
    } catch { toast.error(tx("That did not go through. Nothing was changed and you were not charged.")); }
    finally { setBusy(null); void refresh(); }
  }

  const refresh = useCallback(async () => {
    try { const r = await load(); setRows(r.rows); setFailed(r.failed); } catch { setFailed(true); setRows((p) => p ?? []); }
  }, [load]);
  useEffect(() => { setRows(null); void refresh(); }, [refresh, buyerId]);
  useRealtimeTable({ name: `my-listing-offers-${buyerId}`, table: "offers", filter: `buyer_id=eq.${buyerId}`, debounceMs: 400 }, () => { void refresh(); });

  async function respond(r: BuyerOfferRow, agree: boolean) {
    setBusy(r.offerId);
    try {
      const res = await answer({ data: { offerId: r.offerId, agree, expectedCents: agree ? r.counterCents : null } });
      if (res.ok) toast.success(res.message); else toast.error(res.message);
    } catch { toast.error(tx("That did not go through. Nothing was changed and you were not charged.")); }
    finally { setBusy(null); void refresh(); }
  }

  // A notice about one offer opens this list at that offer.
  useHashHighlight(rows && rows.length ? rows : null);

  if (rows === null) return null;
  if (failed) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{tx("Your Marketplace offers could not be loaded. Please refresh.")}</p>;
  const visibleRows = rows.filter(r => view === 'all' || (view === 'active' ? ['waiting_seller','counter','accepted'].includes(r.state) : !['waiting_seller','counter','accepted'].includes(r.state)));
  if (visibleRows.length === 0) return null;

  return (
    <section aria-label={tx("My Marketplace offers")} data-testid="my-listing-offers" className="space-y-2">
      <h3 className="text-sm font-bold">{tx("My Marketplace offers")}</h3>
      <ul className="space-y-2">
        {visibleRows.map((r) => (
          <li key={r.offerId} id={`my-offer-${r.offerId}`} data-testid="my-listing-offer" className="rounded-lg border bg-card p-2.5">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              {r.imageUrl ? <StorageImage src={r.imageUrl} alt="" loading="lazy" className="h-12 w-12 rounded object-cover" /> : <span className="h-12 w-12 rounded bg-muted" />}
              <div className="min-w-0">
                <Link to="/market/$id" params={{ id: r.listingId }} className="block truncate text-sm font-semibold underline-offset-2 hover:underline">{r.title}</Link>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{tx("Your offer")} <span className="font-bold text-foreground">{money(r.offeredCents)}</span></span>
                  {r.counterCents != null && <><ArrowRight className="h-3 w-3" /><span>{tx("Seller's price")} <span className="font-bold text-primary">{money(r.counterCents)}</span></span></>}
                  {r.listedCents != null && <span>{tx("Listed {{amount}}", { amount: money(r.listedCents) })}</span>}
                </p>
                <p className="mt-0.5 text-xs font-semibold">{STATE[r.state]}</p>
              </div>
            </div>
            {(r.state === "waiting_seller" || r.state === "counter") && (
              <NegotiationCard offerId={r.offerId} viewer="buyer" status={r.state === "counter" ? "countered" : "pending"} listedCents={r.listedCents} offeredCents={r.offeredCents} counterCents={r.counterCents}
                deadline={r.expiresAt} version={`${r.state}-${r.offeredCents}-${r.counterCents ?? 0}`} onExpire={() => void refresh()}
                actions={(facts) => r.state !== "counter" || r.counterCents == null ? null : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-2">
                      <Button size="sm" variant="outline" disabled={busy === r.offerId} onClick={() => void respond(r, false)}><X className="mr-1 h-3 w-3" />{tx("Decline")}</Button>
                      <Button size="sm" variant="secondary" disabled={busy === r.offerId || facts?.countersLeft === 0} onClick={() => { setCounterText(""); setCounterHours(24); setCounterFor(counterFor === r.offerId ? null : r.offerId); }}><Repeat2 className="mr-1 h-3 w-3" />{tx("Counteroffer")}</Button>
                      <Button size="sm" disabled={busy === r.offerId} onClick={() => void respond(r, true)}>{busy === r.offerId ? <Loader2 className="h-3 w-3 animate-spin" /> : <><Check className="mr-1 h-3 w-3" />{tx("Accept")} {money(r.counterCents)}</>}</Button>
                    </div>
                    {facts?.countersLeft === 0 && <p className="text-[11px] text-muted-foreground">{tx("You have used all three counteroffers. You can accept or decline the seller's latest price.")}</p>}
                    {counterFor === r.offerId && facts?.countersLeft !== 0 && (() => {
                      const check = buyerCounterCheck(r.offeredCents, r.counterCents, counterText);
                      return (
                        <form className="flex flex-wrap items-center gap-2" data-testid="buyer-counter-form" onSubmit={(e) => { e.preventDefault(); if (check.ok) void sendCounter(r, check.cents); }}>
                          <label className="sr-only" htmlFor={`buyer-counter-${r.offerId}`}>{tx("Your price (USD)")}</label>
                          <input id={`buyer-counter-${r.offerId}`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={counterText} onChange={(e) => setCounterText(e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" />
                          <div className="basis-full"><OfferDurationPicker value={counterHours} onChange={setCounterHours} disabled={busy === r.offerId} /></div>
                          <Button type="submit" size="sm" disabled={!check.ok || busy === r.offerId}>{tx("Send counteroffer")}</Button>
                          <p className={`basis-full text-[11px] ${counterText && !check.ok ? "text-destructive" : "text-muted-foreground"}`}>{counterText && !check.ok ? check.message : tx("Between your last offer and the seller's price. Sending it starts a fresh window with the length you choose. Nothing is held or charged until one side accepts.")}</p>
                        </form>
                      );
                    })()}
                    <p className="text-[11px] text-muted-foreground">{tx("Accepting holds the item for you and starts a 3-hour payment window. You are charged only when you pay at checkout.")}</p>
                  </div>
                )} />
            )}
            {r.state === "accepted" && (
              <AcceptedOfferCard viewer="buyer" offerId={r.offerId} listedCents={r.listedCents} agreedCents={r.agreedCents} payBy={r.payBy} onExpire={() => void refresh()}>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="outline" disabled={busy === r.offerId} onClick={() => void cancelOffer(r)}>{tx("Cancel Offer")}</Button>
                  <Button asChild size="sm"><Link to="/market/$id" params={{ id: r.listingId }}>{tx("Pay Now")} {money(r.agreedCents)}</Link></Button>
                </div>
              </AcceptedOfferCard>
            )}
            <OfferHistory offerId={r.offerId} viewer="buyer" outcome={r.state} defaultOpen={r.state === "waiting_seller" || r.state === "counter"} />
          </li>
        ))}
      </ul>
    </section>
  );
}
