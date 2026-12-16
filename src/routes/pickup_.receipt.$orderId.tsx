import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import { MapPin, ReceiptText } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, PageTitle, Panel } from "@/components/PageKit";
import { useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { money } from "@/lib/pickupCenter";
import { getPickupReceiptFn } from "@/lib/pickupCheckout.functions";

export const Route = createFileRoute("/pickup_/receipt/$orderId")({
  component: PickupReceiptPage,
  head: () => ({ meta: [
    { title: "Local Pickup receipt — PullBid Live" }, { name: "description", content: "Your Local Pickup payment receipt." },
    { property: "og:title", content: "Local Pickup receipt — PullBid Live" }, { property: "og:description", content: "Your Local Pickup payment receipt." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

const STATUS: Record<string, string> = { open: "Not paid yet", quoted: "Waiting for payment", paid: "Paid", cancelled: "Cancelled before payment — nothing was charged", expired: "Payment window ended — nothing was charged", returned: "Payment could not be accepted and was sent back in full" };

function PickupReceiptPage() {
  const { orderId } = Route.useParams();
  const { user, loading } = useAuth();
  const read = useServerFn(getPickupReceiptFn);
  const { data, failed, reload } = useServerLoad(() => read({ data: { orderId } }), !!user);
  const r = data?.ok ? data.receipt : null;
  // Payment is confirmed by the card processor to our server, not by this page: keep checking for up to three minutes.
  const confirming = !!(data?.ok && data.confirming && r?.status === "quoted");
  const checks = useRef(0);
  useEffect(() => {
    if (!confirming || checks.current >= 45) return;
    const timer = setTimeout(() => { checks.current += 1; reload(); }, 4000);
    return () => clearTimeout(timer);
  }, [confirming, data, reload]);
  const Row = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => <div className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 ${bold ? "border-t border-border pt-2 font-bold" : ""}`}><dt className={bold ? "" : "min-w-0 text-muted-foreground"}>{k}</dt><dd className="tabular-nums">{v}</dd></div>;
  return (
    <AppShell>
      <section className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        <PageTitle icon={ReceiptText} tone="gold" title="Local Pickup receipt" subtitle={r ? r.title : "Your payment record"} />
        {!user ? <EmptyPanel icon={MapPin} title={loading ? "Loading…" : "Sign in to see this receipt"} actions={loading ? undefined : <Link to="/auth" search={{ returnTo: "/pickup" }} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Sign in</Link>} />
          : !data ? <EmptyPanel compact role="status" title={failed ? "Couldn't load this receipt" : "Confirming your payment…"} tone={failed ? "error" : "primary"} />
          : !r ? <EmptyPanel compact title="Receipt not found" tone="error">{data.ok ? "" : data.error}</EmptyPanel>
          : (
            <>
              {confirming && <p role="status" className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs">Confirming your payment with the card processor… This page updates by itself, usually within a minute. You don't need to pay again.</p>}
              <Panel title={confirming ? "Confirming your payment…" : STATUS[r.status] ?? r.status}>
                {r.test && <p className="mb-3 text-xs text-muted-foreground">Test payment — no real money moved.</p>}
                <dl className="space-y-1.5 text-sm">
                  <Row k="Item" v={money(r.merchandiseCents)} />
                  {r.role === "buyer" && <>
                    <Row k="Local Pickup Protection fee" v={money(r.protectionFeeCents)} />
                    {(r.processingFeeCents ?? 0) > 0 && <Row k="Card processing" v={money(r.processingFeeCents)} />}
                    <Row k="Shipping (collected in person)" v={money(0)} />
                    <Row k={`Sales tax${r.taxJurisdiction ? ` (${r.taxJurisdiction})` : ""}`} v={money(r.taxCents)} />
                    {(r.creditAppliedCents ?? 0) > 0 && <Row k="Compensation Wallet credit used" v={`-${money(r.creditAppliedCents)}`} />}
                    <Row k={r.status === "paid" ? ((r.creditAppliedCents ?? 0) > 0 ? "Paid by card" : "Total paid") : "Total"} v={money(r.totalCents)} bold />
                    {(r.refundedTotalCents ?? 0) - (r.restoredCreditCents ?? 0) > 0 && <Row k="Refunded to your card" v={`-${money((r.refundedTotalCents ?? 0) - (r.restoredCreditCents ?? 0))}`} />}
                    {(r.restoredCreditCents ?? 0) > 0 && <Row k="Returned to your Compensation Wallet" v={`-${money(r.restoredCreditCents)}`} />}
                  </>}
                  {r.role === "seller" && r.status === "paid" && <>
                    <Row k="PullBid Live commission" v={`-${money(r.commissionCents)}`} />
                    <Row k="Your earnings from this sale" v={money(r.sellerPayoutCents)} bold />
                  </>}
                  {r.role === "seller" && r.refundedMerchandiseCents > 0 && <Row k="Item amount refunded to the buyer" v={`-${money(r.refundedMerchandiseCents)}`} />}
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">{r.paidAt ? `Paid ${when(r.paidAt)}` : `Started ${when(r.createdAt)}`} · Order {r.orderId.slice(0, 8)}</p>
                {r.role === "seller" && <p className="mt-1 text-xs text-muted-foreground">Sales tax, the buyer's protection fee and card processing are not part of your earnings and are not shown here. Earnings become eligible four hours after the handover; existing payout rules still apply.</p>}
              </Panel>
              {r.refunds && r.refunds.length > 0 && <Panel title="Refunds"><ul className="space-y-1.5 text-sm">{r.refunds.map((x) => <li key={x.at} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span className="min-w-0 text-muted-foreground">{when(x.at)} · {x.reason}</span><span className="tabular-nums">{money(x.cents)}</span></li>)}</ul></Panel>}
              <a href={r.role === "buyer" ? `/orders?pickup=${orderId}` : `/store?section=orders&tab=pickup&order=${orderId}`} className="inline-block rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{r.status === "paid" ? "Schedule your pickup" : "Back to Local Pickup"}</a>
            </>
          )}
      </section>
    </AppShell>
  );
}
