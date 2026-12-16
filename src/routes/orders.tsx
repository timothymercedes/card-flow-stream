import { OrderTrackingHistory } from "@/components/OrderTrackingHistory";
import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { PageTitle } from "@/components/PageKit";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { Package as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS, attachOrderAddresses } from "@/lib/orderAddresses";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Package, Truck, CheckCircle2, CreditCard, Clock, Star } from "lucide-react";
import { toast } from "sonner";
import { ReportDialog } from "@/components/ReportDialog";
import { SellerBadge } from "@/components/SellerBadge";
import { OrderCancellation } from "@/components/OrderCancellation";
import { XCircle } from "lucide-react";
import { WatchTutorial } from "@/components/WatchTutorial";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { MyOffers } from "@/components/MyOffers";
import { MyListingOffers } from "@/components/MyListingOffers";
import { VaultOffersPanel } from "@/components/VaultOffersPanel";
import { StripeCheckout } from "@/components/StripeCheckout";
import { SellerOffersInbox } from "@/components/SellerOffersInbox";
import { useServerFn } from "@tanstack/react-start";
import { confirmEnvelopeReceivedFn } from "@/lib/envelopeRelease.functions";
import { PickupHandoffPanel, usePickupHandoffs } from "@/components/PickupHandoffPanel";
import { ContinuePickup } from "@/components/pickup/ContinuePickup";
import { usePickupSummaries } from "@/components/pickup/usePickupSummaries";
import { addressLine, isLocalPickupOrder } from "@/lib/pickupOrder";
import { getSaleEvidence, type OrderEvidence } from "@/lib/saleEvidence.functions";
import { EvidencePhoto, LiveShowReceipt, SaleEvidencePanel, bestPhoto } from "@/components/SaleEvidence";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { ShippingAddressForm } from "@/components/ShippingAddressForm";
import { correctOrderDeliveryAddress } from "@/lib/orderAddressCorrection.functions";
import type { ShippingAddress } from "@/lib/address";
import { SmartScanPhoto } from "@/components/SmartScanPhoto";
import { getSmartScanEvidence } from "@/lib/smartScan.functions";

export const Route = createFileRoute("/orders")({ component: Orders });


function ShipIcon({ s }: { s: string }) {
  if (s === "delivered") return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (s === "shipped") return <Truck className="h-3.5 w-3.5" />;
  return <Package className="h-3.5 w-3.5" />;
}

function PayBadge({ s }: { s: string }) {
  const map: Record<string, { label: string; cls: string; icon: any }> = {
    awaiting_payment: { label: "Awaiting Payment", cls: "bg-amber-500/15 text-amber-400", icon: Clock },
    paid: { label: "Paid", cls: "bg-primary/15 text-primary", icon: CheckCircle2 },
    refunded: { label: "Refunded", cls: "bg-muted text-muted-foreground", icon: Clock },
  };
  const v = map[s] || map.awaiting_payment;
  const Icon = v.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${v.cls}`}>
      <Icon className="h-3 w-3" /> {tx(v.label)}
    </span>
  );
}

function Orders() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const notifyActivity = useServerFn(notifyActivityFn);
  const [orders, setOrders] = useState<any[]>([]);
  const [paying, setPaying] = useState<string | null>(null);
  const pickups = usePickupHandoffs(orders.map((o) => String(o.id)));
  const pickupCards = usePickupSummaries(Object.keys(pickups).length > 0);
  const isPickup = (o: { id?: string | null; ship_name?: string | null; ship_address?: string | null }) => isLocalPickupOrder(o, pickups);
  // Pickup notices open the exact order here: /orders?pickup=<order id>
  const [focusPickup, setFocusPickup] = useState<string | null>(null);
  useEffect(() => { setFocusPickup(new URLSearchParams(window.location.search).get("pickup")); }, []);
  const [reviews, setReviews] = useState<Record<string, any>>({});
  const [reviewForm, setReviewForm] = useState<Record<string, { rating: number; shipping_rating: number; comment: string; photo_urls: string[] }>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<any | null>(null);
  const [tab, setTab] = useState<"all" | "awaiting" | "shipped" | "delivered">("all");
  const [evidence, setEvidence] = useState<Map<string, OrderEvidence>>(new Map());
  const [receiptShow, setReceiptShow] = useState<string | null>(null);
  const loadEvidence = useServerFn(getSaleEvidence);
  const correctAddress = useServerFn(correctOrderDeliveryAddress);
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [correctingAddress, setCorrectingAddress] = useState<string | null>(null);
  const [smartScans, setSmartScans] = useState<Map<string, { id: string; reference: string; verifiedAt: string }>>(new Map());
  const loadSmartScans = useServerFn(getSmartScanEvidence);

  async function saveAddressCorrection(o: any, a: ShippingAddress) {
    setCorrectingAddress(o.id);
    try {
      await correctAddress({ data: { orderId: o.id, name: a.full_name?.trim() ?? '', street: a.address_line1?.trim() ?? '', city: a.address_city?.trim() ?? '', state: a.address_state?.trim() ?? '', zip: a.address_zip?.trim() ?? '', country: (a.address_country ?? 'US').trim().toUpperCase() } });
      toast.success(tx('Delivery address corrected and carrier validated')); setEditingAddress(null); await load();
    } catch (reason) { toast.error(memberErrorText(reason, 'The order address could not be corrected.')); }
    finally { setCorrectingAddress(null); }
  }


  async function load() {
    if (!user) return;
    const { data: orderRows } = await supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*").eq("buyer_id", user.id).order("created_at", { ascending: false });
    const data = await attachOrderAddresses(supabase, (orderRows || []) as any[], { id: user.id });
    setOrders(data || []);
    const ids = (data || []).map((o: any) => o.id);
    const liveIds = (data || []).filter((o: any) => o.stream_id).map((o: any) => o.id).slice(0, 200);
    if (liveIds.length) loadEvidence({ data: { orderIds: liveIds } }).then((rows) => setEvidence(new Map(rows.map((r) => [r.orderId, r])))).catch(() => undefined);
    if (ids.length) {
      void loadSmartScans({ data: { orderIds: ids } }).then((rows) => {
        const map = new Map<string, { id: string; reference: string; verifiedAt: string }>();
        for (const row of rows) if (row.status === "verified" && row.canDerivative) for (const orderId of row.orderIds) map.set(orderId, { id: row.id, reference: row.reference, verifiedAt: row.verifiedAt });
        setSmartScans(map);
      }).catch(() => setSmartScans(new Map()));
      const { data: revs } = await supabase.from("seller_reviews").select("*").in("order_id", ids).eq("buyer_id", user.id);
      const map: Record<string, any> = {};
      (revs || []).forEach((r) => { map[r.order_id] = r; });
      setReviews(map);
    }
  }
  useEffect(() => { load(); }, [user]);

  // Realtime: order status, payment, shipping, and review updates push live
  useRealtimeTable(
    { name: `orders-buyer-${user?.id ?? "none"}`, table: "orders", filter: user ? `buyer_id=eq.${user.id}` : undefined, enabled: !!user },
    () => load()
  );
  useRealtimeTable(
    { name: `reviews-buyer-${user?.id ?? "none"}`, table: "seller_reviews", filter: user ? `buyer_id=eq.${user.id}` : undefined, enabled: !!user },
    () => load()
  );

  async function submitReview(o: any) {
    const f = reviewForm[o.id] || { rating: 5, shipping_rating: 5, comment: "", photo_urls: [] };
    const { error } = await supabase.from("seller_reviews").insert({
      order_id: o.id,
      seller_id: o.seller_id,
      buyer_id: user!.id,
      buyer_username: profile?.username || "buyer",
      rating: f.rating,
      shipping_rating: f.shipping_rating,
      comment: f.comment || null,
      photo_urls: f.photo_urls || [],
    });
    if (error) return toast.error(memberErrorText(error));
    toast.success(tx("Review submitted"));
    load();
  }

  async function uploadReviewPhoto(orderId: string, file: File) {
    if (!user) return;
    if (file.size > 8 * 1024 * 1024) return toast.error(tx("Photo must be under 8MB"));
    setUploadingPhoto(orderId);
    const path = `${user.id}/${orderId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`;
    const { error } = await managedStorageUpload("review-photos", path, file, { contentType: file.type, label: "Review photo" });
    setUploadingPhoto(null);
    if (error) return toast.error(memberErrorText(error));
    const { data: pub } = supabase.storage.from("review-photos").getPublicUrl(path);
    const cur = reviewForm[orderId] || { rating: 5, shipping_rating: 5, comment: "", photo_urls: [] };
    setReviewForm({ ...reviewForm, [orderId]: { ...cur, photo_urls: [...(cur.photo_urls || []), pub.publicUrl] } });
  }

  // Payment is confirmed only server-side by Stripe (signed webhook). The browser
  // never writes payment_status; this just opens the embedded Stripe checkout.
  function payNow(o: any) {
    setPaying(paying === o.id ? null : o.id);
  }

  const confirmEnvelopeReceived = useServerFn(confirmEnvelopeReceivedFn);
  async function deliver(o: any) {
    // Untracked envelopes: the server records the buyer's confirmation (it releases the seller's earnings).
    if (o.envelope_mailed_at && !o.buyer_received_at) {
      const r = await confirmEnvelopeReceived({ data: { orderId: o.id } }).catch(() => ({ ok: false as const, unavailable: false as const, error: "Couldn't confirm. Please try again." }));
      if (r.ok) { toast.success(tx("Thanks — marked as received")); load(); return; }
      if (!r.unavailable) return toast.error(memberErrorText(r.error));
    }
    const { error } = await supabase.from("orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", o.id);
    if (error) return toast.error(memberErrorText(error));
    void notifyActivity({ data: { event: "order_delivered", orderId: o.id } }).catch(() => {});
    toast.success(tx("Marked delivered"));
    load();
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">{tx("My Orders")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{tx("Sign in to view your orders.")}</p>
        <Link to="/auth" search={{ returnTo: "/orders" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">{tx("Sign In")}</Link>
      </div>
    </AppShell>
  );

  const counts = {
    all: orders.length,
    awaiting: orders.filter((o) => (o.payment_status || "awaiting_payment") === "awaiting_payment").length,
    shipped: orders.filter((o) => o.status === "shipped").length,
    delivered: orders.filter((o) => o.status === "delivered").length,
  };
  const filtered = orders.filter((o) => {
    if (tab === "all") return true;
    if (tab === "awaiting") return (o.payment_status || "awaiting_payment") === "awaiting_payment";
    return o.status === tab;
  });

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl px-4 py-4">
        <div className="pb-hero mb-4 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <PageTitle icon={HeroIcon} tone="primary" title={<>{tx("My Orders")}</>} subtitle={<>{tx("Items you've purchased")}</>} />
          </div>
          <WatchTutorial routePath="/orders" label="Shipping help" />
        </div>
        <div className="mb-3"><FinalSaleNotice variant="compact" context="receipt" /></div>
        <div className="mb-4 space-y-4">
          <SellerOffersInbox />
          <MyOffers />
          {user && <MyListingOffers buyerId={user.id} />}
          {user && <VaultOffersPanel userId={user.id} side="buyer" />}
        </div>
        <div className="sticky top-0 z-20 -mx-4 mb-3 flex flex-wrap gap-1.5 border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          {([
            { v: "all", label: "All" },
            { v: "awaiting", label: "Awaiting" },
            { v: "shipped", label: "Shipped" },
            { v: "delivered", label: "Delivered" },
          ] as const).map((t) => (
            <button key={t.v} onClick={() => setTab(t.v)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${tab === t.v ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>
              {tx(t.label)} <span className="ml-1 opacity-70">{counts[t.v]}</span>
            </button>
          ))}
        </div>
        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 py-12 text-center">
            <Package className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-semibold">{orders.length === 0 ? "No orders yet" : `No ${tab} orders`}</p>
            <p className="mt-1 text-xs text-muted-foreground">{tx("Browse the marketplace to find your next pull.")}</p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((o) => {
            const pay = o.payment_status || "awaiting_payment";
            const salePhoto = bestPhoto(evidence.get(o.id));
            return (
              <div key={o.id} className="rounded-xl border border-border/60 bg-card p-3 shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-lg)]">

                <div className="flex items-start gap-3">
                  {salePhoto ? <EvidencePhoto item={salePhoto} alt={o.title} /> : o.item_image_url && <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt={o.title} className="h-20 w-20 rounded-lg object-cover sm:h-24 sm:w-24" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold">{o.title}</p>
                      {o.order_number && (
                        <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary" title={tx("Order number — share this with support")}>
                          {o.order_number}
                        </span>
                      )}
                    </div>
                    {o.description && <p className="line-clamp-2 text-[11px] text-muted-foreground">{o.description}</p>}
                    <p className="text-xs font-semibold text-primary">${Number(o.amount).toFixed(2)}</p>
                    <div className="mt-0.5"><SellerBadge sellerId={o.seller_id} /></div>
                    {o.seller_id && (
                      <Link to="/messages/$userId" params={{ userId: o.seller_id }} search={{ ctx: `order:${o.id}` }} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                        {tx("Message seller about this order")}
                      </Link>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <OrderStatusPill order={o} viewer="buyer" pickup={isPickup(o)} />
                      {o.stream_id && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400" title={tx("Winning bid recorded server-side")}>
                          ✓ Verified bid
                        </span>
                      )}
                      {pay === "paid" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400" title={tx("Payment captured and held by Stripe")}>
                          🔒 Payment secured
                        </span>
                      )}
                      {o.stream_id && pay !== "awaiting_payment" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary" title={tx("Auction finalized by server")}>
                          🏆 Auction finalized
                        </span>
                      )}
                      {o.status !== "pending" && pay === "paid" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary" title={tx("Order confirmed and queued for fulfillment")}>
                          ✓ Order confirmed
                        </span>
                      )}
                      {o.stream_id && (
                        <Link to="/live/$id" params={{ id: o.stream_id }} className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                          🔴 Live sale
                        </Link>
                      )}
                      <ReportDialog targetType="order" targetId={o.id} targetLabel={o.title} />
                    </div>
                  </div>
                </div>
                {o.stream_id && <SaleEvidencePanel evidence={evidence.get(o.id)} title={o.title} />}
                {o.stream_id && (
                  <button onClick={() => setReceiptShow(o.stream_id)} className="mt-2 rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold text-foreground">{tx("View show receipt")}</button>
                )}
                {isPickup(o) ? <p className="mt-2 text-[11px] text-muted-foreground">{tx("Local Pickup — no shipping. The meeting place is shown in the pickup steps below.")}</p> : <p className="mt-2 text-[11px] text-muted-foreground">Ship to: {o.ship_address ? addressLine([o.ship_name, o.ship_address, addressLine([o.ship_city, o.ship_state, o.ship_zip]).replace(/, /g, " ")]) : `${[o.ship_state, o.ship_country].filter(Boolean).join(", ") || "address"} (full address unavailable right now)`}</p>}
                {pay === 'paid' && o.status === 'pending' && !o.tracking_number && !o.label_transaction_id && !isPickup(o) && <>
                  <button type="button" disabled={correctingAddress === o.id} onClick={() => setEditingAddress(editingAddress === o.id ? null : o.id)} className="mt-1 text-[11px] font-semibold text-primary underline">{editingAddress === o.id ? 'Close address correction' : 'Correct delivery address'}</button>
                  {editingAddress === o.id && <div className="mt-2 rounded-xl border border-border p-3"><p className="mb-2 text-[11px] text-muted-foreground">Same state/country only, so the paid tax stays unchanged. The carrier must validate the correction.</p><ShippingAddressForm compact onSaved={a => { void saveAddressCorrection(o, a); }} /></div>}
                </>}
                {o.tracking_number && (
                  <p className="text-[11px] text-primary">
                    Tracking: {o.tracking_url
                      ? <a href={o.tracking_url} target="_blank" rel="noreferrer" className="underline">{o.tracking_number}</a>
                      : o.tracking_number}
                    {o.carrier && <span className="ml-1 text-muted-foreground">({o.carrier})</span>}
                  </p>
                )}
                {o.tracking_number && <OrderTrackingHistory orderId={o.id} />}
                {smartScans.get(o.id) && <div className="mt-2 rounded-lg border border-primary/25 bg-primary/5 p-2">
                  <div className="flex items-center gap-2">
                    <SmartScanPhoto evidenceId={smartScans.get(o.id)!.id} reference={smartScans.get(o.id)!.reference} verifiedAt={smartScans.get(o.id)!.verifiedAt} />
                    <div className="min-w-0 text-[10px]"><p className="font-semibold text-primary">Verified through PB Smart Scan</p><p className="mt-0.5 text-muted-foreground">{new Date(smartScans.get(o.id)!.verifiedAt).toLocaleString()} · {smartScans.get(o.id)!.reference}</p><p className="mt-1 font-medium">Awaiting carrier acceptance until a genuine carrier update arrives.</p></div>
                  </div>
                </div>}
                {pickupCards.map[o.id] ? <ContinuePickup p={pickupCards.map[o.id]!} from="orders" focus={focusPickup === o.id} onChanged={() => { pickupCards.reload(); load(); }} /> : <PickupHandoffPanel info={pickups[o.id]} paid={pay === "paid"} onDone={load} />}
                {pay === "awaiting_payment" && (
                  <button
                    onClick={() => payNow(o)}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground disabled:opacity-60"
                  >
                    <CreditCard className="h-4 w-4" />
                    {paying === o.id ? "Close payment" : "Pay Now"}
                  </button>
                )}
                {pay === "awaiting_payment" && paying === o.id && (
                  <div className="mt-2">
                    <StripeCheckout sellerId={o.seller_id} orderId={o.id} subtotalCents={Math.round(Number(o.amount || 0) * 100)} />
                  </div>
                )}
                {pay === "refunded" && (
                  <div className="mt-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-400">
                    ✓ Refund issued — funds return to your card in 5–10 business days.
                  </div>
                )}
                {o.status !== "cancelled" && pay !== "refunded" && (
                  <button
                    onClick={() => setCancelOrder(o)}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-muted py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {pay === "paid" ? "Request refund / cancel" : "Request cancellation"}
                  </button>
                )}
                {pay === "paid" && o.status === "shipped" && !isPickup(o) && (
                  <>
                    {o.envelope_mailed_at && <p className="mt-2 text-[11px] text-muted-foreground">{tx("Mailed without tracking — allow 3–7 business days. Tell us when it arrives, or report a problem if it doesn't.")}</p>}
                    <button onClick={() => deliver(o)} className="mt-2 w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground">{o.envelope_mailed_at ? "I received it" : "Mark Delivered"}</button>
                  </>
                )}
                {o.status === "delivered" && (
                  reviews[o.id] ? (
                    <div className="mt-2 rounded-lg bg-muted/40 p-2 text-[11px]">
                      <p className="font-semibold">{tx("Your review")}</p>
                      <div className="mt-1 flex gap-3">
                        <span className="inline-flex items-center gap-0.5">
                          {[1,2,3,4,5].map((i) => <Star key={i} className={`h-3 w-3 ${i <= reviews[o.id].rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`} />)}
                          <span className="ml-1">overall</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          {[1,2,3,4,5].map((i) => <Star key={i} className={`h-3 w-3 ${i <= reviews[o.id].shipping_rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`} />)}
                          <span className="ml-1">shipping</span>
                        </span>
                      </div>
                      {reviews[o.id].comment && <p className="mt-1 text-muted-foreground">"{reviews[o.id].comment}"</p>}
                      {reviews[o.id].photo_urls?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {reviews[o.id].photo_urls.map((u: string) => (
                            <StorageImage key={u} src={u} alt="" className="h-12 w-12 rounded object-cover" />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 space-y-2 rounded-lg bg-muted/40 p-2">
                      <p className="text-[11px] font-semibold">{tx("Rate this seller")}</p>
                      {(["rating", "shipping_rating"] as const).map((k) => (
                        <div key={k} className="flex items-center gap-2">
                          <span className="w-16 text-[10px] text-muted-foreground">{k === "rating" ? "Overall" : "Shipping"}</span>
                          {[1,2,3,4,5].map((i) => {
                            const cur = reviewForm[o.id]?.[k] ?? 5;
                            return (
                              <button
                                key={i}
                                onClick={() => setReviewForm({ ...reviewForm, [o.id]: { ...{ rating: 5, shipping_rating: 5, comment: "", photo_urls: [] }, ...(reviewForm[o.id] || {}), [k]: i } })}
                                aria-label={`${i} stars`}
                              >
                                <Star className={`h-4 w-4 ${i <= cur ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`} />
                              </button>
                            );
                          })}
                        </div>
                      ))}
                      <input
                        type="text"
                        placeholder={tx("Optional comment (how was the shipping & item?)")}
                        value={reviewForm[o.id]?.comment || ""}
                        onChange={(e) => setReviewForm({ ...reviewForm, [o.id]: { ...{ rating: 5, shipping_rating: 5, comment: "", photo_urls: [] }, ...(reviewForm[o.id] || {}), comment: e.target.value } })}
                        className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
                      />
                      <div className="space-y-1">
                        {(reviewForm[o.id]?.photo_urls?.length ?? 0) > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {reviewForm[o.id]!.photo_urls.map((u, idx) => (
                              <div key={u} className="relative">
                                <StorageImage src={u} alt="" className="h-12 w-12 rounded object-cover" />
                                <button
                                  onClick={() => {
                                    const cur = reviewForm[o.id]!;
                                    setReviewForm({ ...reviewForm, [o.id]: { ...cur, photo_urls: cur.photo_urls.filter((_, i) => i !== idx) } });
                                  }}
                                  className="absolute -right-1 -top-1 rounded-full bg-background px-1 text-[9px] font-bold text-destructive"
                                  aria-label={tx("Remove photo")}
                                >×</button>
                              </div>
                            ))}
                          </div>
                        )}
                        <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg bg-card py-1.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground">
                          {uploadingPhoto === o.id ? "Uploading…" : "📷 Add photo (optional)"}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={uploadingPhoto === o.id || (reviewForm[o.id]?.photo_urls?.length ?? 0) >= 4}
                            onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadReviewPhoto(o.id, f); e.target.value = ""; }}
                          />
                        </label>
                      </div>
                      <button onClick={() => submitReview(o)} className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground">{tx("Submit review")}</button>
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
        <LiveShowReceipt open={!!receiptShow} onClose={() => setReceiptShow(null)} evidence={evidence} orders={orders.filter((x) => x.stream_id && x.stream_id === receiptShow)} />
        {cancelOrder && (
          <OrderCancellation
            order={cancelOrder}
            role="buyer"
            onClose={() => setCancelOrder(null)}
            onChanged={load}
          />
        )}
      </div>
    </AppShell>
  );
}
