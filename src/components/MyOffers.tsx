import { StorageImage } from '@/components/StorageMedia';
/**
 * MyOffers — buyer-side list of active/recent offers.
 *
 * Visibility: RLS already restricts to the buyer themselves. Each row shows a
 * per-second countdown to expires_at and the relevant action buttons:
 *   - turn=seller (waiting on seller): Cancel
 *   - turn=buyer  (counter awaiting):  Accept counter / Counter back / Decline
 *
 * Real-time: subscribes to queue_offers for this buyer; refreshes on any change.
 * Auto-expire: when the countdown hits zero we re-fetch — the server-side cron
 * sweeps `expires_at < now()` rows and releases authorizations.
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, X, Loader2, ArrowRight, Check, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import {
  cancelOffer,
  buyerAcceptCounter,
  buyerDeclineCounter,
  buyerCounterBack,
} from "@/lib/offers.functions";
import { OfferCountdown } from "@/components/OfferCountdown";
import { CounterOfferDialog } from "@/components/CounterOfferDialog";
import { OfferPriceLines } from "@/components/OfferPriceLines";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function MyOffers({ view = "all" }: { view?: "all" | "active" | "history" } = {}) {
  const { user } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [counterFor, setCounterFor] = useState<any | null>(null);
  const [acceptFor, setAcceptFor] = useState<any | null>(null);
  const [acceptTotal, setAcceptTotal] = useState<number | null>(null);

  const doCancel = useServerFn(cancelOffer);
  const doAccept = useServerFn(buyerAcceptCounter);
  const doDecline = useServerFn(buyerDeclineCounter);
  const doCounter = useServerFn(buyerCounterBack);

  const load = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("queue_offers" as any)
      .select(
        "id, amount, counter_amount, status, payment_status, expires_at, turn, last_action_by, created_at, queue_item_id, auction_queue:queue_item_id(title, image_url, min_offer)",
      )
      .eq("buyer_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    setRows((data as any[]) || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`my-offers-${user.id}`)
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "queue_offers", filter: `buyer_id=eq.${user.id}` },
        () => load(),
      )
      .subscribe();
  return () => { supabase.removeChannel(ch); };
  }, [user?.id]);

  const wrap = async (id: string, fn: () => Promise<any>, okMsg: string) => {
    setBusy(id);
    try { await fn(); toast.success(okMsg); load(); }
    catch (e: any) { toast.error(e?.message || "Failed"); }
    finally { setBusy(null); }
  };

  if (!user) return null;
  if (loading) return <div className="text-sm text-muted-foreground p-4">Loading offers…</div>;
    const visibleRows = rows.filter(r => { const active = ['pending','countered','accepted','open'].includes(r.status) && Date.parse(r.expires_at) > Date.now(); return view === 'all' || (view === 'active' ? active : !active); });
  if (!visibleRows.length) return null;

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold">My Offers</h3>
      {visibleRows.map((r) => {
        const aq = r.auction_queue;
        const isActive = (r.status === "pending" || r.status === "countered") &&
          r.payment_status === "authorized" &&
          new Date(r.expires_at) > new Date();
        const waitingOnSeller = isActive && r.turn === "seller";
        const counterAwaiting = r.status === "countered" && r.turn === "buyer" && isActive;
        const standing = Number(r.counter_amount ?? r.amount);

        return (
          <div key={r.id} className="rounded-lg border bg-card p-2.5 space-y-2">
            <div className="flex items-center gap-3">
              {aq?.image_url ? (
                <StorageImage src={aq.image_url} alt="" className="h-12 w-12 rounded object-cover" />
              ) : (
                <div className="h-12 w-12 rounded bg-muted" />
              )}
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm truncate">{aq?.title || "Item"}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-foreground">${Number(r.amount).toFixed(2)}</span>
                  {r.counter_amount && (
                    <>
                      <ArrowRight className="h-3 w-3" />
                      <span className="font-bold text-primary">${Number(r.counter_amount).toFixed(2)}</span>
                      <Badge variant="outline" className="text-[10px]">counter</Badge>
                    </>
                  )}
                  <Badge variant="outline" className="text-[10px]">{r.status}</Badge>
                  {r.payment_status === "authorized" && (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="h-3 w-3" /> card authorized
                    </span>
                  )}
                  {r.payment_status === "captured" && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">paid</span>
                  )}
                </div>
                {isActive && (
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">
                      {counterAwaiting ? "Respond in" : "Seller responds in"}
                    </span>
                    <OfferCountdown to={r.expires_at} onExpire={load} compact />
                  </div>
                )}
              </div>
            </div>

            {waitingOnSeller && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => wrap(r.id, () => doCancel({ data: { offerId: r.id } }), "Offer cancelled — authorization released")}
                  disabled={busy === r.id}
                >
                  {busy === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <><X className="h-3 w-3 mr-1" /> Cancel offer</>}
                </Button>
              </div>
            )}

            {counterAwaiting && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => wrap(r.id, () => doDecline({ data: { offerId: r.id } }), "Counter declined")}
                  disabled={busy === r.id}
                >
                  <X className="h-3 w-3 mr-1" /> Decline
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setCounterFor(r)}
                  disabled={busy === r.id}
                >
                  <RefreshCcw className="h-3 w-3 mr-1" /> Counter back
                </Button>
                <Button
                  size="sm"
                  onClick={() => { setAcceptTotal(null); setAcceptFor(r); }}
                  disabled={busy === r.id}
                >
                  {busy === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <><Check className="h-3 w-3 mr-1" /> Accept ${Number(r.counter_amount).toFixed(2)}</>}
                </Button>
              </div>
            )}
          </div>
        );
      })}

      {acceptFor && (
        <Dialog open onOpenChange={(o) => { if (!o) setAcceptFor(null); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-base">Accept ${Number(acceptFor.counter_amount).toFixed(2)} for {acceptFor.auction_queue?.title || "this item"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <OfferPriceLines queueItemId={acceptFor.queue_item_id} amount={Number(acceptFor.counter_amount)} onTotal={setAcceptTotal} />
              <p className="text-xs text-muted-foreground">Accepting charges your saved card this total now. Your earlier hold is released.</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setAcceptFor(null)}>Cancel</Button>
                <Button
                  disabled={acceptTotal == null || busy === acceptFor.id}
                  onClick={() => {
                    const id = acceptFor.id; const total = acceptTotal ?? undefined;
                    setAcceptFor(null);
                    wrap(id, () => doAccept({ data: { offerId: id, expectedTotalCents: total } }), "Counter accepted — payment captured");
                  }}
                >
                  {acceptTotal != null ? `Pay $${(acceptTotal / 100).toFixed(2)}` : "Working out the price…"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {counterFor && (
        <CounterOfferDialog
          open={!!counterFor}
          onClose={() => setCounterFor(null)}
          title={`Counter back on ${counterFor.auction_queue?.title || "item"}`}
          currentAmount={Number(counterFor.counter_amount ?? counterFor.amount)}
          minAmount={counterFor.auction_queue?.min_offer ?? undefined}
          side="buyer"
          priceForQueueItemId={counterFor.queue_item_id}
          busy={busy === counterFor.id}
          onSubmit={(amt, hours, totalCents) => {
            const id = counterFor.id;
            wrap(id, () => doCounter({ data: { offerId: id, newAmount: amt, expiresInHours: hours, expectedTotalCents: totalCents } }), "Counter sent");
            setCounterFor(null);
          }}
        />
      )}
    </div>
  );
}
