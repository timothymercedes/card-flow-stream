import { MemberAttention } from "@/components/MemberAttention";
import { ManagementPagination } from '@/components/ManagementPagination';
import { managementPage, readManagementRows } from '@/lib/managementLists';
import { OrderTrackingHistory } from "@/components/OrderTrackingHistory";
import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { OrderStatusPill } from "@/components/OrderStatusPill";
import { PageTitle } from "@/components/PageKit";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { Package as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { useRef, useEffect, useState } from "react";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS, attachOrderAddresses } from "@/lib/orderAddresses";
import { deliveryAddressLocked } from "@/lib/shippingStages";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Package, Truck, CheckCircle2, CreditCard, Clock, Star } from "lucide-react";
import { toast } from "sonner";
import { ReportDialog } from "@/components/ReportDialog";
import { SellerBadge } from "@/components/SellerBadge";
import { OrderCancellation } from "@/components/OrderCancellation";
import { OrderReturnPanel } from "@/components/OrderReturnPanel";
import { XCircle } from "lucide-react";
import { WatchTutorial } from "@/components/WatchTutorial";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { MyOffers } from "@/components/MyOffers";
import { MyListingOffers } from "@/components/MyListingOffers";
import { VaultOffersPanel } from "@/components/VaultOffersPanel";
import { StripeCheckout } from "@/components/StripeCheckout";
import { ListControls } from "@/components/ListControls";
import { ORDER_SORTS, ORDER_SORT_LABEL, asOrderSort, isUnpaidWin, canConfirmUntrackedReceipt } from "@/lib/orderList";
import { PURCHASE_DATES, PURCHASE_DATE_LABEL, PURCHASE_DIVISIONS, PURCHASE_DIVISION_LABEL, PURCHASE_TABS, PURCHASE_TAB_LABEL, asPurchaseDate, asPurchaseDivision, asPurchaseTab, orderDivision, purchaseInTab, purchaseMatches, purchaseInSection, visiblePurchases, sortPurchases, type Purchase, type PurchaseTab } from "@/lib/unifiedOrders";
import { OtherPurchaseCard, useOtherPurchases, type OtherPurchase } from "@/components/UnifiedPurchaseCards";
import { OrderProgress } from "@/components/OrderProgress";
import { FixPaymentModal, type FailedOrder } from "@/components/FixPaymentModal";
import { timeLeftLabel, winDisplayTitle } from "@/lib/paymentRecovery";
import { UNPAID_WIN_RULE, unpaidWinDeadline, unpaidWinState } from "@/lib/unpaidWin";
import { ChevronDown } from "lucide-react";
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
import { SmartScanStatus } from "@/components/SmartScanStatus";
import { getSmartScanEvidence } from "@/lib/smartScan.functions";

export const Route = createFileRoute("/orders")({
  head: () => ({ meta: [{ title: 'My Purchases & Orders — PullBid Live' }, { name: 'description', content: 'Manage payments, active offers, orders, packages, local pickups and purchase history.' }, { property: 'og:title', content: 'My Purchases & Orders — PullBid Live' }, { property: 'og:description', content: 'Your purchases, organized by what needs attention.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: string; sort?: string; q?: string; pickup?: string; src?: string; when?: string; section?: string; page?: string } => {
    const text = (k: string) => (typeof search[k] === "string" && search[k] ? { [k]: String(search[k]).slice(0, 80) } : {});
    return { ...text("tab"), ...text("sort"), ...text("q"), ...text("pickup"), ...text("src"), ...text("when"), ...text("section"), ...text("page") };
  },
  component: Orders,
});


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

const purchaseDate = (v?: string | null) => (v ? new Date(v).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null);

function Orders() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const notifyActivity = useServerFn(notifyActivityFn);
  // The member's own order list as last shown in this tab stays on screen while it is read again.
  const shownBefore = useRef(recallPage<{ orders: any[]; reviews: Record<string, any> }>(user?.id, "orders")).current;
  const [orders, setOrders] = useState<any[]>(shownBefore?.orders ?? []);
  const [ordersFailed, setOrdersFailed] = useState(false);
  const [ordersRead, setOrdersRead] = useState(!!shownBefore);
  const [paying, setPaying] = useState<string | null>(null);
  const pickups = usePickupHandoffs(orders.map((o) => String(o.id)));
  const pickupCards = usePickupSummaries(Object.keys(pickups).length > 0);
  const isPickup = (o: { id?: string | null; ship_name?: string | null; ship_address?: string | null }) => isLocalPickupOrder(o, pickups);
  // Pickup notices open the exact order here: /orders?pickup=<order id>
  const [focusPickup, setFocusPickup] = useState<string | null>(null);
  useEffect(() => { setFocusPickup(new URLSearchParams(window.location.search).get("pickup")); }, []);
  const [reviews, setReviews] = useState<Record<string, any>>(shownBefore?.reviews ?? {});
  const [reviewForm, setReviewForm] = useState<Record<string, { rating: number; shipping_rating: number; comment: string; photo_urls: string[] }>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<any | null>(null);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const section = ['payment','offers','orders','tracking','pickup','history'].includes(search.section ?? '') ? search.section! : search.tab || search.src || search.q ? 'orders' : 'home';
  // Older links opened the buyer's pickups with tab=pickup; Local Pickup is a division now.
  const legacyPickup = search.tab === "pickup" && !search.src;
  const tab = asPurchaseTab(search.tab), sort = asOrderSort(search.sort), query = search.q ?? "", division = legacyPickup ? "pickup" : asPurchaseDivision(search.src), when = asPurchaseDate(search.when);
  // PB Bazaar orders and PB Trade exchanges stay in their own records; they are only listed here.
  const other = useOtherPurchases(user?.id);
  // A win that still needs payment is fixed right here, with the same window the show uses; never through the cart.
  const [recover, setRecover] = useState<FailedOrder | null>(null);
  const [showTitles, setShowTitles] = useState<Record<string, string>>({});
  const [showEnded, setShowEnded] = useState<Record<string, string | null>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNowMs(Date.now()), 30_000); return () => clearInterval(t); }, []);
  // The choice lives in the page address, so it survives a refresh, Back and a shared link.
  const setList = (next: { tab?: string; sort?: string; q?: string; src?: string; when?: string; section?: string; page?: string }) => void navigate({ to: ".", replace: true, search: (prev) => {
    const merged: Record<string, string | undefined> = { ...prev, ...next, page: next.page ?? "1" };
    if (merged["tab"] === "all") merged["tab"] = undefined; if (merged["sort"] === "newest") merged["sort"] = undefined; if (!merged["q"]) merged["q"] = undefined; if (merged["src"] === "all") merged["src"] = undefined; if (merged["when"] === "any") merged["when"] = undefined;
    return Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined));
  } });
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [evidence, setEvidence] = useState<Map<string, OrderEvidence>>(new Map());
  const [receiptShow, setReceiptShow] = useState<string | null>(null);
  const loadEvidence = useServerFn(getSaleEvidence);
  const correctAddress = useServerFn(correctOrderDeliveryAddress);
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [correctingAddress, setCorrectingAddress] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<Record<string, string>>({});
  const [smartScans, setSmartScans] = useState<Map<string, { id: string; reference: string; verifiedAt: string }>>(new Map());
  const loadSmartScans = useServerFn(getSmartScanEvidence);

  async function saveAddressCorrection(o: any, a: ShippingAddress) {
    setCorrectingAddress(o.id);
    try {
      await correctAddress({ data: { orderId: o.id, name: a.full_name?.trim() ?? '', street: a.address_line1?.trim() ?? '', city: a.address_city?.trim() ?? '', state: a.address_state?.trim() ?? '', zip: a.address_zip?.trim() ?? '', country: (a.address_country ?? 'US').trim().toUpperCase() } });
      setAddressError((m) => ({ ...m, [o.id]: '' }));
      toast.success(tx('Delivery address corrected and carrier validated')); setEditingAddress(null);
      // The change is saved; a failed refresh must not read as a failed correction.
      try { await load(); } catch { /* the list refreshes on the next visit */ }
    } catch (reason) {
      // The form stays open with what was entered, and the reason stays on screen after the toast goes.
      const text = memberErrorText(reason, 'The order address could not be corrected. Nothing was changed or charged. Check your connection and try again, or contact Support.');
      setAddressError((m) => ({ ...m, [o.id]: text })); toast.error(text, { duration: 9000 });
    }
    finally { setCorrectingAddress(null); }
  }


  async function load() {
    if (!user) return;
    const { data: orderRows, error: ordersError } = await readManagementRows((from,to) => supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*", { count: "exact" }).eq("buyer_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to));
    // Keep what is on screen (and what was remembered) when the read fails; unread orders must not look like no orders.
    if (ordersError) { console.error("orders could not be loaded", ordersError); setOrdersFailed(true); return; }
    setOrdersFailed(false);
    const data = await attachOrderAddresses(supabase, (orderRows || []) as any[], { id: user.id });
    setOrders(data || []);
    setOrdersRead(true);
    const ids = (data || []).map((o: any) => o.id);
    const liveIds = (data || []).filter((o: any) => o.stream_id).map((o: any) => o.id).slice(0, 200);
    const showIds = [...new Set((data || []).map((o: any) => o.stream_id).filter(Boolean))].slice(0, 200) as string[];
    if (showIds.length) void supabase.from("live_streams").select("id,title,ended_at").in("id", showIds).then(({ data: shows }) => { setShowTitles(Object.fromEntries((shows || []).map((x: any) => [x.id, x.title]))); setShowEnded(Object.fromEntries((shows || []).map((x: any) => [x.id, x.ended_at ?? null]))); }, () => undefined);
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
      rememberPage(user.id, "orders", { orders: data || [], reviews: map });
    } else rememberPage(user.id, "orders", { orders: [], reviews: {} });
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

  const purchaseShowIds = [...new Set(orders.map(o => o.stream_id).filter(Boolean))] as string[];
  useRealtimeTable({ name: `purchase-show-state-${user?.id}-${purchaseShowIds.join("-")}`, table: 'live_streams', filter: `id=in.(${purchaseShowIds.join(',')})`, enabled: !!user && purchaseShowIds.length > 0 }, () => { void load(); });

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
      return toast.error(memberErrorText(r.unavailable ? "Receipt confirmation is temporarily unavailable. Please try again." : r.error));
    }
    toast.error(tx("Carrier tracking confirms delivery for this shipment."));
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">{tx("My Purchases & Orders")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{tx("Sign in to view your orders.")}</p>
        <Link to="/auth" search={{ returnTo: "/orders" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">{tx("Sign In")}</Link>
      </div>
    </AppShell>
  );

  const unpaidWins = orders.filter(o => isUnpaidWin(o) && Object.hasOwn(showEnded,o.stream_id) && !showEnded[o.stream_id]);
  const shownTitle = (o: any) => (o.stream_id ? winDisplayTitle(o.title, showTitles[o.stream_id]) : o.title);
  type Entry = Extract<Purchase<any>, { kind: "order" }> | OtherPurchase;
  const entries: Entry[] = [
    ...orders.map((o): Entry => ({ kind: "order", key: `order:${o.id}`, division: orderDivision(o, isPickup(o)), at: o.paid_at || o.created_at || null, amount: Number(o.amount ?? 0) || 0, order: o, pickup: isPickup(o) })),
    ...other.entries,
  ];
  // Counts use the same division, date and search test as the list, so a number on a status always matches what opening it shows.
  const extra = (p: Entry) => (p.kind === "order" ? [p.order.carrier, shownTitle(p.order)] : []);
  const scoped = entries.filter((p) => purchaseMatches(p, { division, tab: "all", date: when, query, nowMs }, extra(p)));
  const endedWin = (p: Entry) => p.kind === 'order' && isUnpaidWin(p.order) && !!showEnded[p.order.stream_id];
  const inSection = (p: Entry, key: string) => purchaseInSection(p, key, endedWin(p));
  const counts = Object.fromEntries(PURCHASE_TABS.map((t) => [t, visiblePurchases(scoped, section, t, endedWin).length])) as Record<PurchaseTab, number>;
  // Each card states how many of the member's own purchases it opens; offers are counted inside their own lists.
  const sectionCount = (key: string) => (key === 'offers' ? undefined : loadFailed ? null : scoped.filter((p) => inSection(p, key)).length);
  const filtered = sortPurchases(visiblePurchases(scoped, section, tab, endedWin), sort);
  const page = managementPage(filtered, Number(search.page) || 1);
  const loadFailed = ordersFailed || other.bazaarFailed || other.tradesFailed;
  const filtering = tab !== "all" || sort !== "newest" || !!query || division !== "all" || when !== "any";

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-7xl px-4 py-4">
        {/* Only what needs the buyer: payment, a seller's counteroffer, a dispute. Routine orders and the cart are not attention. */}
        <MemberAttention only={["payment", "buyerOffers", "buyerDisputes"]} quietWhenClear className="mb-2 sm:mb-4" />
        <div data-testid="orders-heading" className="pb-hero mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 sm:mb-4 sm:flex sm:flex-wrap sm:justify-between sm:gap-3 sm:p-5 [&_h1]:text-lg sm:[&_h1]:text-3xl max-sm:[&_h1+p]:hidden max-sm:[&_h1]:truncate">
          <div className="min-w-0">
            <PageTitle icon={HeroIcon} tone="primary" title={<>{tx("My Purchases & Orders")}</>} subtitle={<>{tx("Everything you bought across PullBid Live, in one place")}</>} />
          </div>
          <WatchTutorial routePath="/orders" label="Shipping help" />
        </div>
        {/* On a phone the policy notice sits under the list, so the first order is not pushed down by it. */}
        <div className="mb-3 hidden sm:block"><FinalSaleNotice variant="compact" context="receipt" /></div>
        <nav aria-label={tx("Purchase sections")} className={section === 'home' ? "mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3" : "-mx-1 mb-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:mb-3"}>
          {([['payment','Payment Required'],['offers','Active Offers'],['orders','My Orders'],['tracking','Track Packages'],['pickup','Local Pickup'],['history','Purchase and Offer History']] as const).map(([key,label]) => <Link key={key} to="/orders" search={{ section: key }} aria-current={section === key ? 'page' : undefined} data-testid={`orders-section-${key}`} className={`pb-panel grid ${section === 'home' ? 'min-h-14 p-3 text-sm' : 'min-h-11 shrink-0 px-3 py-1.5 text-xs'} grid-cols-[minmax(0,1fr)_auto] items-center gap-2 font-bold ${section === key ? 'border-primary text-primary' : ''}`}><span className={section === 'home' ? "min-w-0" : "whitespace-nowrap"}>{tx(label)}</span>{(() => { const n = sectionCount(key); return n === undefined || (!ordersRead && !loadFailed) || other.loading ? null : <span className={`min-w-7 rounded-full px-2 py-0.5 text-center text-xs tabular-nums ${n && key === 'payment' ? 'bg-destructive/15 text-destructive' : n ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>{n ?? '—'}</span>; })()}</Link>)}
        </nav>
        {(section === 'offers' || section === 'history') && <div className="mb-4 space-y-4">
          <MyOffers view={section === 'offers' ? 'active' : 'history'} />
          <MyListingOffers buyerId={user.id} view={section === 'offers' ? 'active' : 'history'} />
          <VaultOffersPanel userId={user.id} side="buyer" view={section === 'offers' ? 'active' : 'history'} />
          <Link to="/offers" className="inline-flex min-h-11 items-center text-xs font-semibold text-primary">{tx("Open Bids & Offers")}</Link>
        </div>}
        {section === 'home' && <p className="pb-panel mb-4 p-4 text-sm text-muted-foreground">{tx("Choose a section to manage active purchases or browse your retained history.")}</p>}
        {section !== 'home' && section !== 'offers' && <>
        {unpaidWins.length > 0 && tab !== "payment" && (
          <div data-testid="payment-required-banner" className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm">
            <p className="min-w-0"><span className="font-bold">{tx("Payment Required")}: {unpaidWins.length}.</span> <span className="text-muted-foreground">{tx("An auction you won is waiting for payment. Your win is kept until the payment time ends.")}</span></p>
            <button type="button" onClick={() => setList({ tab: "payment", src: "all" })} className="min-h-11 shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">{tx("Pay now")}</button>
          </div>
        )}
        <details data-testid="order-more-filters" open={division !== "all" || when !== "any" || undefined} className="mb-0 sm:mb-2"><summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-bold text-muted-foreground">{tx("More filters")}{(division !== "all" || when !== "any") && <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{(division !== "all" ? 1 : 0) + (when !== "any" ? 1 : 0)}</span>}</summary>
        <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={tx("Division")}>
            {PURCHASE_DIVISIONS.map((v) => (
              <button key={v} type="button" role="tab" aria-selected={division === v} data-testid={`order-source-${v}`} onClick={() => setList({ src: v })}
                className={`min-h-11 shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${division === v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{tx(PURCHASE_DIVISION_LABEL[v])}</button>
            ))}
          </div>
          <label className="shrink-0">
            <span className="sr-only">{tx("Purchase date")}</span>
            <select data-testid="order-date-filter" value={when} onChange={(e) => setList({ when: e.target.value })} className="h-11 w-full rounded-lg bg-input px-2 text-xs font-semibold outline-hidden ring-1 ring-border/60 focus:ring-2 focus:ring-ring sm:w-auto">
              {PURCHASE_DATES.map((v) => <option key={v} value={v}>{tx(PURCHASE_DATE_LABEL[v])}</option>)}
            </select>
          </label>
        </div></details>
        <ListControls sticky compact search={query} onSearch={(q) => setList({ q })} searchPlaceholder="Search product name, order number or tracking"
          tabs={PURCHASE_TABS.map((t) => ({ value: t, label: t === "awaiting" ? "Awaiting" : PURCHASE_TAB_LABEL[t], count: counts[t] }))} tab={tab} onTab={(t) => setList({ tab: t })}
          sorts={ORDER_SORTS.map((v) => ({ value: v, label: ORDER_SORT_LABEL[v] }))} sort={sort} onSort={(v) => setList({ sort: v })}
          shown={filtered.length} total={entries.length} noun={entries.length === 1 ? "order" : "orders"} canClear={filtering} onClear={() => setList({ tab: "all", sort: "newest", q: "", src: "all", when: "any" })} />
        {loadFailed && (
          <p role="alert" data-testid="purchases-partial" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            {ordersFailed && <span className="block" data-testid="purchases-orders-failed">{tx("Your orders could not be loaded right now. They are still saved; please try again.")}</span>}
            {other.bazaarFailed && <span className="block">{tx("PB Bazaar orders could not be loaded right now, so they are missing from this list.")}</span>}
            {other.tradesFailed && <span className="block">{tx("PB Trade exchanges could not be loaded right now, so they are missing from this list.")}</span>}
          </p>
        )}
        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border/60 bg-card/40 py-12 text-center">
            <Package className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-semibold">{other.loading && entries.length === 0 ? tx("Loading…") : entries.length === 0 ? (loadFailed ? tx("Some orders could not be loaded") : tx("No orders yet")) : tx("No orders match")}</p>
            <p className="mt-1 px-4 text-xs text-muted-foreground">{entries.length === 0 ? (loadFailed ? tx("Please try again in a moment.") : tx("Browse the Marketplace to find something you like.")) : tx("Try another word, or clear the filters.")}</p>
          </div>
        )}
        <ManagementPagination page={page.current} pages={page.pages} onPage={n => setList({ page: String(n) })} />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {page.rows.map((p) => {
            if (p.kind !== "order") return <OtherPurchaseCard key={p.key} p={p} userId={user.id} />;
            const o = p.order;
            const pay = o.payment_status || "awaiting_payment";
            const salePhoto = bestPhoto(evidence.get(o.id));
            // Compact by default; an order that needs the buyer (payment, pickup steps) opens by itself.
            const unpaidWin = isUnpaidWin(o);
            // The Owner's rule: pay in the show, or within 3 hours after it ends.
            const showOver = unpaidWin ? unpaidWinState(showEnded[o.stream_id], nowMs) : "in_show";
            const payLeft = unpaidWin ? timeLeftLabel(unpaidWinDeadline(showEnded[o.stream_id]), nowMs) : null;
            const open = opened[o.id] ?? (pay === "awaiting_payment" || unpaidWin || focusPickup === o.id || paying === o.id || (!!pickupCards.map[o.id] && o.status !== "delivered" && o.status !== "cancelled"));
            return (
              <div key={o.id} className="rounded-xl border border-border/60 bg-card p-3 shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-lg)]">

                <div className="flex items-start gap-3">
                  {salePhoto ? <EvidencePhoto item={salePhoto} alt={o.title} /> : o.item_image_url && <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" className="h-20 w-20 shrink-0 rounded-lg bg-muted object-cover sm:h-24 sm:w-24" />}
                  {!salePhoto && !o.item_image_url && <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-muted sm:h-24 sm:w-24"><Package className="h-7 w-7 text-muted-foreground" /></span>}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold">{shownTitle(o)}</p>
                      {o.order_number && (
                        <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary" title={tx("Order number — share this with support")}>
                          {o.order_number}
                        </span>
                      )}
                    </div>
                    {o.description && <p className="line-clamp-2 text-[11px] text-muted-foreground">{o.description}</p>}
                    <p className="text-xs"><span className="font-semibold text-primary">${Number(o.amount).toFixed(2)}</span>{purchaseDate(o.paid_at || o.created_at) && <span className="ml-2 text-muted-foreground">{o.paid_at ? tx("Purchased") : tx("Ordered")} {purchaseDate(o.paid_at || o.created_at)}</span>}</p>
                    <div className="mt-0.5"><SellerBadge sellerId={o.seller_id} /></div>
                    {o.seller_id && (
                      <Link to="/messages/$userId" params={{ userId: o.seller_id }} search={{ ctx: `order:${o.id}` }} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                        {tx("Message seller about this order")}
                      </Link>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span data-testid="order-division" className="inline-flex items-center rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-400">{tx(PURCHASE_DIVISION_LABEL[p.division])}</span>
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
                <OrderProgress order={o} pickup={isPickup(o)} />
                {unpaidWin && (
                  <div data-testid="payment-required-card" className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs">
                    <p className="font-bold text-rose-200">{pay === "failed" ? tx("The automatic payment for this win did not go through.") : tx("This win is waiting for its automatic payment.")}</p>
                    <p className="mt-0.5 text-muted-foreground">{payLeft ? <span data-testid="pay-countdown" className="font-bold tabular-nums text-amber-300">{tx("Time left to pay")}: {payLeft}. </span> : showOver === "expired" ? <span className="font-bold text-red-400">{tx("The time to pay has passed.")} </span> : null}{tx(UNPAID_WIN_RULE)} {tx("A won auction is a purchase commitment and cannot be removed. If it is not paid in time, the nonpayment rules apply.")}</p>
                    {showOver !== 'expired' && Object.hasOwn(showEnded,o.stream_id) ? <Link to="/live/$id" params={{ id: o.stream_id }} data-testid="payment-required-pay" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">Return to live to fix payment</Link> : <p role="status" className="mt-2 text-xs text-muted-foreground">{showOver === 'expired' ? 'Show ended — this win is not payable. Any processing payment is being reconciled before inventory is released.' : 'Checking whether the show is still active…'}</p>}

                  </div>
                )}
                <button type="button" aria-expanded={open} onClick={() => setOpened((m) => ({ ...m, [o.id]: !open }))} className="mt-2 flex min-h-9 w-full items-center justify-center gap-1 rounded-lg bg-muted/60 text-[11px] font-semibold text-muted-foreground hover:text-foreground">
                  {open ? tx("Hide details") : tx("Show details and actions")} <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
                </button>
                {open && <>
                {o.stream_id && <SaleEvidencePanel evidence={evidence.get(o.id)} title={o.title} />}
                {o.stream_id && (
                  <button onClick={() => setReceiptShow(o.stream_id)} className="mt-2 rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-semibold text-foreground">{tx("View show receipt")}</button>
                )}
                {isPickup(o) ? <p className="mt-2 text-[11px] text-muted-foreground">{tx("Local Pickup — no shipping. The meeting place is shown in the pickup steps below.")}</p> : <p className="mt-2 text-[11px] text-muted-foreground">Ship to: {o.ship_address ? addressLine([o.ship_name, o.ship_address, addressLine([o.ship_city, o.ship_state, o.ship_zip]).replace(/, /g, " ")]) : `${[o.ship_state, o.ship_country].filter(Boolean).join(", ") || "address"} (full address unavailable right now)`}</p>}
                {pay === 'paid' && o.status === 'pending' && !deliveryAddressLocked(o) && !isPickup(o) && <>
                  <button type="button" disabled={correctingAddress === o.id} onClick={() => setEditingAddress(editingAddress === o.id ? null : o.id)} className="mt-1 text-[11px] font-semibold text-primary underline">{editingAddress === o.id ? 'Close address correction' : 'Correct delivery address'}</button>
                  {editingAddress === o.id && <div className="mt-2 rounded-xl border border-border p-3"><p className="mb-2 text-[11px] text-muted-foreground">{tx('Same state and country only. The carrier checks the address, and tax is compared with what you paid. Nothing is charged. This changes this order only; your saved address stays as it is.')}</p><ShippingAddressForm compact profileSave={false} busy={correctingAddress === o.id} saveLabel={tx('Correct this order’s address')} onSaved={a => { void saveAddressCorrection(o, a); }} />{addressError[o.id] && <p role="alert" className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-xs font-medium text-destructive">{addressError[o.id]}</p>}</div>}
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
                  <div className="flex items-start gap-2">
                    <SmartScanPhoto evidenceId={smartScans.get(o.id)!.id} reference={smartScans.get(o.id)!.reference} verifiedAt={smartScans.get(o.id)!.verifiedAt} />
                    <SmartScanStatus order={o} reference={smartScans.get(o.id)!.reference} verifiedAt={smartScans.get(o.id)!.verifiedAt} />
                  </div>
                </div>}
                {pickupCards.map[o.id] ? <ContinuePickup p={pickupCards.map[o.id]!} from="orders" focus={focusPickup === o.id} onChanged={() => { pickupCards.reload(); load(); }} /> : <PickupHandoffPanel info={pickups[o.id]} paid={pay === "paid"} onDone={load} />}
                {pay === "awaiting_payment" && !o.stream_id && (
                  <button
                    onClick={() => payNow(o)}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground disabled:opacity-60"
                  >
                    <CreditCard className="h-4 w-4" />
                    {paying === o.id ? "Close payment" : "Pay Now"}
                  </button>
                )}
                {pay === "awaiting_payment" && !o.stream_id && paying === o.id && (
                  <div className="mt-2">
                    <StripeCheckout sellerId={o.seller_id} orderId={o.id} subtotalCents={Math.round(Number(o.amount || 0) * 100)} />
                  </div>
                )}
                {pay === "refunded" && (
                  <div className="mt-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-400">
                    ✓ Refund issued — funds return to your card in 5–10 business days.
                  </div>
                )}
                {(o.status === "delivered" || o.status === "completed" || o.shipping_status === "delivered") && <OrderReturnPanel order={o} role="buyer" onChanged={load} />}
                {o.status !== "cancelled" && pay !== "refunded" && (
                  <button
                    onClick={() => setCancelOrder(o)}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-muted py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {pay === "paid" ? "Request refund / cancel" : "Request cancellation"}
                  </button>
                )}
                {canConfirmUntrackedReceipt(o, isPickup(o)) && (
                  <>
                    {o.envelope_mailed_at && <p className="mt-2 text-[11px] text-muted-foreground">{tx("Mailed without tracking — allow 3–7 business days. Tell us when it arrives, or report a problem if it doesn't.")}</p>}
                    <button onClick={() => deliver(o)} className="mt-2 w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground">{tx("I received it")}</button>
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
                          <span className="ml-1">{isPickup(o) ? tx("pickup") : tx("shipping")}</span>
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
                          <span className="w-16 text-[10px] text-muted-foreground">{k === "rating" ? tx("Overall") : isPickup(o) ? tx("Pickup") : tx("Shipping")}</span>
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
                        placeholder={isPickup(o) ? tx("Optional comment (how was the pickup and the item?)") : tx("Optional comment (how was the shipping & item?)")}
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
                </>}
              </div>
            );
          })}
        </div>
        </>}
        <div className="mt-4 sm:hidden"><FinalSaleNotice variant="compact" context="receipt" /></div>
        <FixPaymentModal order={recover} onClose={() => setRecover(null)} onResolved={() => { setRecover(null); void load(); }} />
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
