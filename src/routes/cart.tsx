import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useBuyerFeeLabel } from "@/hooks/useBuyerFeeLabel";
import { buyerFeeLineName } from "@/lib/buyerFeeLabel";
import { PageTitle } from "@/components/PageKit";
import { cartGroupIsRetail, cartGroupKey, cartGroupSeller } from "@/lib/companyRetail";
import { ShoppingBag as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS } from "@/lib/orderAddresses";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { ShoppingBag, CreditCard, Package, X, MapPin, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { StripeCheckout } from "@/components/StripeCheckout";
import { CartCoupon } from "@/components/CartCoupon";
import { WatchTutorial } from "@/components/WatchTutorial";
import { IntlWarningBanner } from "@/components/InternationalShippingWarning";
import { ShippingEstimator } from "@/components/ShippingEstimator";
import { ShippingAddressForm } from "@/components/ShippingAddressForm";
import { isValidShippingAddress, validateAddress, type ShippingAddress } from "@/lib/address";
import { BuyerRestrictionBanner } from "@/components/BuyerRestrictionBanner";
import { InsuranceOption } from "@/components/insurance/InsuranceOption";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { taxAddressStamp } from "@/lib/tax/taxAddress";
import { INTL_PROCESSING_FEE_RATE } from "@/lib/marketplaceFeeRates";
import { marketplaceBuyerPlatformFeeCents } from "@/lib/feePolicy";
import { useServerFn } from "@tanstack/react-start";
import { syncCartShipping } from "@/lib/cartShipping.functions";
import { cancelAcceptedOffer } from "@/lib/acceptedOfferCheckout.functions";
import type { CartVaultOffers } from "@/lib/vaultOfferCheckout";
import { CART_SOLD_MESSAGE, payableCartTotals } from "@/lib/cartAvailability";
import { orderItemCents, type CartAcceptedOffers } from "@/lib/acceptedOfferOrder";
import { useRealtimeChannel } from "@/lib/realtime";
import { CartProductDetails } from "@/components/CartProductDetails";
import { useQueries } from "@tanstack/react-query";
import { RealPaymentWarning } from "@/components/RealPaymentWarning";
import { AcceptedOfferCard, TimeBar } from "@/components/NegotiationCard";
import { OFFER_PAY_WINDOW_MINUTES } from "@/lib/acceptedOfferRelease";
import { getCartQuote } from "@/lib/cartQuote.functions";
import type { CartQuote } from "@/lib/cartQuote";

import { useCheckoutEnvironment } from "@/lib/checkoutStripeJs";
type CartSeller = { username: string | null; avatar_url: string | null; shop_name: string | null };

export const Route = createFileRoute("/cart")({ component: Cart, head: () => ({ meta: [
  { title: "Your cart — PullBid Live" }, { name: "description", content: "Review and securely pay for your PullBid Live collectible orders." },
  { property: "og:title", content: "Your cart — PullBid Live" }, { property: "og:description", content: "Your collectible orders and secure checkout." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }) });

/** A short stable name for a set of listing ids, so the live subscription restarts when the set changes. */
const cartKeyHash = (key: string) => { let h = 5381; for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0; return h.toString(36); };

function Cart() {
  useTxLanguage();
  const feeLabel = useBuyerFeeLabel();
  const QUOTE_ENV = useCheckoutEnvironment();
  const SELLER_PAYS_PROCESSING = QUOTE_ENV === "sandbox";
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [liveWins, setLiveWins] = useState(0);
  // A cart that could not be read is never shown as an empty cart.
  const [loadFailed, setLoadFailed] = useState(false);
  const [checkoutSeller, setCheckoutSeller] = useState<string | null>(null);
  const [buyerCountry, setBuyerCountry] = useState<string>("US");
  const [sellerCountries, setSellerCountries] = useState<Record<string, string>>({});
  const [buyerAddress, setBuyerAddress] = useState<ShippingAddress | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [insuranceFeeCents, setInsuranceFeeCents] = useState(0);
  const [discounts, setDiscounts] = useState<Record<string, { code: string; original_amount: number; discount_amount: number }>>({});

  const [soldIds, setSoldIds] = useState<Set<string>>(new Set());
  const [offers, setOffers] = useState<CartAcceptedOffers>({ byOrderId: {}, needAddress: [] });
  const [vaultOffers, setVaultOffers] = useState<CartVaultOffers>({ byOrderId: {}, needAddress: [] });
  const soldSeen = useRef<Set<string>>(new Set());
  const syncShipping = useServerFn(syncCartShipping);
  const cancelOffer = useServerFn(cancelAcceptedOffer);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  async function cancelAccepted(listingId: string, title: string) {
    if (!window.confirm(`Cancel your accepted offer on "${title}"? You will not be charged and the item goes back on sale.`)) return;
    setCancelling(listingId);
    try {
      const r = await cancelOffer({ data: { listingId } });
      if (r.ok) { toast.success(r.message); setCheckoutSeller(null); } else toast.error(r.message);
    } catch { toast.error("The offer could not be cancelled. Nothing was changed; please try again."); }
    finally { setCancelling(null); void load(); }
  }
  async function load() {
    if (!user) return;
    // Combine shipping per seller and apply card/package rules before showing totals.
    const synced = await syncShipping().catch(() => null);
    if (synced?.removedPickupOnly?.length) toast.message(`${synced.removedPickupOnly.join(", ")}: now Local Pickup only, so it was removed from your shipping cart. Nothing was charged — open the listing and choose Pick up in person.`);
    if (synced?.acceptedOffers) setOffers(synced.acceptedOffers);
    if (synced?.vaultOffers) setVaultOffers(synced.vaultOffers);
    if (synced?.availabilityKnown) {
      const next = new Set(synced.soldOrderIds);
      // Tell the buyer once when an item they were about to pay for has just been bought by someone else.
      if ([...next].some((id) => !soldSeen.current.has(id))) toast.error(tx(CART_SOLD_MESSAGE));
      soldSeen.current = next;
      setSoldIds(next);
    }
    const { data, error } = await supabase.from("orders")
      .select(ORDER_MEMBER_COLUMNS as "*")
      .eq("buyer_id", user.id)
      .eq("payment_status", "awaiting_payment")
      .order("created_at", { ascending: false });
    // Keep what is on screen when the read fails; an unread cart must not look empty.
    if (error) { console.error("cart could not be loaded", error); setLoadFailed(true); return; }
    setLoadFailed(false);
    // A won auction is a purchase commitment, not a cart item: it is paid in the show or under Payment Required in
    // My Orders and cannot be removed here.
    setLiveWins((data || []).filter((o: any) => !!o.stream_id).length);
    setOrders((data || []).filter((o: any) => !o.stream_id));
    const ids = (data || []).map((o: any) => o.id);
    if (ids.length) {
      const { data: r } = await supabase.from("coupon_redemptions").select("order_id,code,original_amount,discount_amount").in("order_id", ids);
      setDiscounts(Object.fromEntries((r || []).map((x: any) => [x.order_id, x])));
    } else setDiscounts({});
  }
  useEffect(() => { load(); }, [user]);

  // Re-sync cart when the app returns to the foreground (mobile backgrounding /
  // tab switch) so paid items clear and new awaiting-payment rows appear.
  useEffect(() => {
    if (!user) return;
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);


  // Live updates: when a listing in this cart sells, or one of these orders is paid, the cart rechecks at once.
  const listingKey = useMemo(() => [...new Set(orders.map((o) => o.listing_id).filter(Boolean) as string[])].sort().join(","), [orders]);
  useRealtimeChannel({ name: `cart-${user?.id ?? "guest"}-${cartKeyHash(listingKey)}`, enabled: !!user }, (ch) => {
    let wired = ch.on("postgres_changes" as any, { event: "*", schema: "public", table: "orders", filter: `buyer_id=eq.${user?.id}` } as any, () => { void load(); });
    if (listingKey) wired = wired.on("postgres_changes" as any, { event: "UPDATE", schema: "public", table: "listings", filter: `id=in.(${listingKey})` } as any, () => { void load(); });
    return wired;
  });
  // A quiet recheck while the cart is open, in case a live update is missed on a weak connection.
  useEffect(() => {
    if (!user || !listingKey) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, listingKey]);
  // A payment form that is open for a seller closes the moment one of its items sells.
  useEffect(() => {
    if (checkoutSeller && orders.some((o) => o.seller_id === cartGroupSeller(checkoutSeller) && soldIds.has(o.id))) setCheckoutSeller(null);
  }, [soldIds, orders, checkoutSeller]);

  useEffect(() => {
    if (!user) return;
    supabase.from("profiles")
      .select("full_name,address_line1,address_city,address_state,address_zip,address_country,phone")
      .eq("id", user.id).maybeSingle()
      .then(({ data }) => {
        if (data) {
          setBuyerAddress(data as ShippingAddress);
          if (data.address_country) setBuyerCountry(String(data.address_country).toUpperCase());
        }
      });
  }, [user]);

  useEffect(() => {
    const ids = Array.from(new Set(orders.map((o) => o.seller_id))).filter((id) => !(id in sellerCountries));
    if (!ids.length) return;
    Promise.all(ids.map((id) =>
      (supabase.rpc as any)("seller_country", { _seller_id: id }).then((r: any) => [id, String(r.data || "US").toUpperCase()] as const)
    )).then((entries) => {
      setSellerCountries((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    }).catch(() => {});
  }, [orders]);

  const groups = useMemo(() => {
    const m: Record<string, any[]> = {};
    const isUuid = (v: unknown): v is string =>
      typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    for (const o of orders) {
      if (!isUuid(o.seller_id)) continue; // skip orphaned cart rows with no seller
      // PB Store company retail is paid on its own, never together with a member's listings.
      const k = cartGroupKey(o as { seller_id: string; company_retail?: boolean | null });
      (m[k] = m[k] || []).push(o);
    }
    return m;
  }, [orders]);

  // Each seller's real picture and name, linked to their storefront.
  const [sellers, setSellers] = useState<Record<string, CartSeller>>({});
  const sellerKey = Array.from(new Set(Object.keys(groups).filter((k) => !cartGroupIsRetail(k)).map(cartGroupSeller))).sort().join(",");
  useEffect(() => {
    const ids = sellerKey ? sellerKey.split(",").filter((id) => !(id in sellers)) : [];
    if (!ids.length) return;
    let cancelled = false;
    // The public projection: members cannot read another member's profile row directly.
    void supabase.rpc("public_profiles_by_ids", { _ids: ids }).then(({ data }) => {
      if (cancelled || !data) return;
      setSellers((prev) => ({ ...prev, ...Object.fromEntries(data.map((p) => [p.id, { username: p.username, avatar_url: p.avatar_url, shop_name: null }])) }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellerKey]);

  // The exact total the payment page charges, asked once per seller and again only when the cart or address changes.
  const quoteFn = useServerFn(getCartQuote);
  const quoteInputs = Object.entries(groups).map(([groupKey, all]) => {
    const payable = all.filter((o) => !soldIds.has(o.id));
    return { groupKey, sellerId: cartGroupSeller(groupKey), orderIds: payable.map((o) => o.id as string).sort(), stamp: payable.map((o) => `${o.id}:${o.amount}:${o.shipping_amount ?? 0}`).sort().join("|") };
  });
  const addressStamp = taxAddressStamp(buyerAddress);
  const quoteResults = useQueries({ queries: quoteInputs.map((g) => ({
    queryKey: ["cart-quote", user?.id, g.groupKey, g.stamp, addressStamp, QUOTE_ENV],
    enabled: !!user && !!QUOTE_ENV && g.orderIds.length > 0, staleTime: 5 * 60_000, retry: false,
    queryFn: (): Promise<CartQuote> => quoteFn({ data: { sellerId: g.sellerId, orderIds: g.orderIds, environment: QUOTE_ENV as "sandbox" | "live" } }),
  })) });
  const quotes: Record<string, CartQuote | undefined> = Object.fromEntries(quoteInputs.map((g, i) => [g.groupKey, quoteResults[i]?.data]));

  async function handlePaymentSuccess(sellerId: string) {
    const ids = (groups[sellerId] || []).map((o) => o.id);
    toast.success(`Paid ${ids.length} item${ids.length === 1 ? "" : "s"} — confirming…`);
    setCheckoutSeller(null);
    // Webhook marks orders paid. Poll briefly for confirmation.
    setTimeout(load, 1500);
    setTimeout(load, 4000);
  }

  async function removeItem(orderId: string) {
    const { data: removed, error } = await supabase.from("orders").delete().eq("id", orderId).eq("payment_status", "awaiting_payment").select("id");
    if (error) return toast.error(error.message);
    if (!removed?.length) { load(); return toast.error("Not removed. This item can no longer be taken out of the cart."); }
    toast.success("Removed");
    load();
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">{tx("My Cart")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{tx("Sign in to view your cart.")}</p>
        <Link to="/auth" search={{ returnTo: "/cart" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign In</Link>
      </div>
    </AppShell>
  );

  const checkoutItems = checkoutSeller ? (groups[checkoutSeller] || []).filter((o) => !soldIds.has(o.id)) : [];
  const checkoutSubtotal = checkoutItems.reduce((a, o) => a + Number(o.amount || 0), 0);
  const checkoutOrderIds = checkoutItems.map((o) => o.id);
  const addressV = validateAddress(buyerAddress);
  const addressOk = addressV.ok;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-6xl px-4 py-4">
        <div className="pb-hero mb-3 flex items-center justify-between gap-2 p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="primary" title={<>{tx("My Cart")}</>} />
          <WatchTutorial routePath="/cart" label="Checkout help" />
        </div>
        <p className="mb-4 text-sm text-muted-foreground">{tx("Pay once per seller — combined shipping is already applied.")}</p>


        <div className="mb-3"><BuyerRestrictionBanner /></div>
        {liveWins > 0 && (
          <div data-testid="cart-live-wins" className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p className="min-w-0"><span className="font-bold">{tx("Auction wins waiting for payment")}: {liveWins}.</span> <span className="text-muted-foreground">{tx("Wins are paid in the show or in My Orders, not in the cart.")}</span></p>
            <Link to="/orders" search={{ tab: "payment" }} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">{tx("Payment Required")}</Link>
          </div>
        )}



        {loadFailed && (
          <div role="alert" data-testid="cart-load-failed" className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <p className="min-w-0"><span className="font-bold">{tx("Your cart could not be loaded.")}</span> <span className="text-muted-foreground">{tx("Your items are still saved and nothing was charged. Please try again.")}</span></p>
            <button type="button" onClick={() => void load()} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">{tx("Try again")}</button>
          </div>
        )}
        {!loadFailed && Object.keys(groups).length === 0 && offers.needAddress.length === 0 && (
          <div className="rounded-xl bg-card p-8 text-center">
            <Package className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">{tx("No items waiting to pay.")}</p>
            <Link to="/live" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{tx("Browse live")}</Link>
          </div>
        )}

        {(Object.keys(groups).length > 0 || offers.needAddress.length > 0) && !addressOk && (
          <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <div className="flex-1 text-xs">
                <p className="font-bold text-amber-700 dark:text-amber-300">{tx("Add a shipping address to check out")}</p>
                <p className="mt-0.5 text-amber-700/80 dark:text-amber-300/80">Sellers can't ship without {addressV.missing.slice(0, 3).join(", ")}{addressV.missing.length > 3 ? "…" : ""}.</p>
              </div>
              <button
                onClick={() => setShowAddressForm((s) => !s)}
                className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black"
              >
                {showAddressForm ? "Hide" : "Add address"}
              </button>
            </div>
            {showAddressForm && (
              <div className="mt-3">
                <ShippingAddressForm onSaved={(a) => { setBuyerAddress(a); setShowAddressForm(false); void load(); }} compact />
              </div>
            )}
          </div>
        )}

        {Object.keys(groups).length > 0 && addressOk && buyerAddress && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-[11px]">
            <div className="flex min-w-0 items-center gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span className="truncate"><span className="font-bold">{tx("Ship to:")}</span> {buyerAddress.full_name}, {buyerAddress.address_line1}, {buyerAddress.address_city} {buyerAddress.address_state} {buyerAddress.address_zip} {buyerAddress.address_country}</span>
            </div>
            <button type="button" onClick={() => setShowAddressForm(s => !s)} className="min-h-11 shrink-0 font-bold text-primary">{tx("Change")}</button>
          </div>
        )}

        {addressOk && showAddressForm && <ShippingAddressForm compact onSaved={a => { setBuyerAddress(a); setShowAddressForm(false); void load(); }} />}

        {vaultOffers.needAddress.map((w) => (
          <div key={w.offerId} data-testid="cart-vault-offer-needs-address" className="pb-panel mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
            <div className="min-w-0">
              <p className="line-clamp-2 text-sm font-semibold">{w.title}</p>
              <p className="text-sm text-muted-foreground"><span className="text-base font-extrabold text-foreground">${(w.agreedCents / 100).toFixed(2)}</span></p>
              {w.payBy && <div className="mt-1"><TimeBar deadline={w.payBy} start={new Date(Date.parse(w.payBy) - OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString()} label="Time left to pay" onExpire={() => void load()} testId="cart-vault-offer-time" /></div>}
            </div>
            <button onClick={() => setShowAddressForm(true)} className="min-h-11 shrink-0 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{tx("Add address to pay")}</button>
          </div>
        ))}

        {offers.needAddress.map((w) => (
          <div key={w.listingId} data-testid="cart-offer-needs-address" className="pb-panel mb-3 flex items-center gap-2 p-3">
            {w.imageUrl && <StorageImage src={w.imageUrl} alt={w.title} className="h-20 w-20 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-semibold">{w.title}</p>
              <p className="mt-0.5 inline-block rounded bg-primary/15 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-primary">{tx("Accepted Offer · Reserved for you")}</p>
              <p className="text-sm text-muted-foreground"><span className="text-base font-extrabold text-foreground">${(w.offerCents / 100).toFixed(2)}</span>{w.listPriceCents != null && <> · was <span className="line-through">${(w.listPriceCents / 100).toFixed(2)}</span></>}</p>
              {w.payBy && <div className="mt-1"><TimeBar deadline={w.payBy} start={new Date(Date.parse(w.payBy) - OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString()} label="Time left to pay" onExpire={() => void load()} testId="cart-offer-time" /></div>}
            </div>
            <button onClick={() => setShowAddressForm(true)} className="min-h-11 shrink-0 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{tx("Add address to pay")}</button>
          </div>
        ))}

        {orders.some((o) => soldIds.has(o.id)) && (
          <div role="alert" data-testid="cart-sold-alert" className="mb-3 flex items-start gap-2 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="font-bold text-destructive">{tx(CART_SOLD_MESSAGE)}</p>
              <p className="mt-0.5 text-muted-foreground">{tx("Sold items are not charged. Remove them to check out the rest of your cart.")}</p>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {Object.entries(groups).map(([groupKey, allItems]) => {
            const sellerId = cartGroupSeller(groupKey), isRetail = cartGroupIsRetail(groupKey);
            const due = payableCartTotals(allItems, soldIds);
            const items = due.payable;
            const hasSold = due.soldCount > 0;
            const total = due.totalCents / 100;
            const sellerCountry = isRetail ? "US" : sellerCountries[sellerId] || "US";
            const isIntl = sellerCountry !== buyerCountry;
            const subtotalCents = due.totalCents;
            const merchCents = items.reduce((a, o) => a + Math.max(0, Math.round(Number(o.amount || 0) * 100) - Math.round(Number(o.shipping_amount || 0) * 100)), 0);
            const isLiveGroup = items.some((o) => !!o.stream_id);
            // Live fees depend on the buyer's payment count in the show; the exact amount is shown at payment.
            const platformFeeCents = isLiveGroup ? 0 : marketplaceBuyerPlatformFeeCents(merchCents);
            const intlFeeCents = isIntl ? Math.round(subtotalCents * INTL_PROCESSING_FEE_RATE) : 0;
            // Sales tax is never estimated here: it comes from the tax service for the delivery address, on the quote or the payment page.
            const estTotalCents = subtotalCents + platformFeeCents + intlFeeCents;
            const seller = isRetail ? undefined : sellers[sellerId];
            const q = quotes[groupKey];
            const quote = q?.ready ? q : null;
            const dueCents = items.length === 0 ? 0 : quote ? quote.totalCents : estTotalCents;
            const hasOffer = items.some((o) => offers.byOrderId[o.id] || vaultOffers.byOrderId[o.id]);
            const openPay = () => (addressOk ? setCheckoutSeller(groupKey) : setShowAddressForm(true));
            return (
              <section key={groupKey} data-testid="cart-seller-group" className="pb-panel overflow-hidden p-0">
                {!isRetail && <RealPaymentWarning sellerId={sellerId} viewerId={user?.id} live={QUOTE_ENV === "live"} />}
                <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 p-4">
                  {seller?.username ? (
                    <Link to="/seller/$username" params={{ username: seller.username }} data-testid="cart-seller-link" className="flex min-w-0 items-center gap-3 rounded-lg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary">
                      {seller.avatar_url
                        ? <StorageImage src={seller.avatar_url} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-border" />
                        : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-muted text-base font-bold ring-1 ring-border">{seller.username.slice(0, 1).toUpperCase()}</span>}
                      <span className="min-w-0">
                        <span className="block truncate text-base font-bold">{seller.shop_name || `@${seller.username}`}</span>
                        <span className="block truncate text-xs text-muted-foreground">{seller.shop_name ? `@${seller.username} · ` : ""}{allItems.length} item{allItems.length === 1 ? "" : "s"}{hasSold ? ` · ${due.soldCount} sold` : ""} · <span className="font-semibold text-primary">{tx("Visit store")}</span></span>
                      </span>
                    </Link>
                  ) : isRetail ? <p className="min-w-0 text-sm font-bold"><span className="block truncate text-base">PB Store</span><span className="block truncate text-xs font-normal text-muted-foreground">Sold by PullBid Live · {allItems.length} item{allItems.length === 1 ? "" : "s"}{hasSold ? ` · ${due.soldCount} sold` : ""}</span></p>
                  : <p className="text-sm font-bold">{allItems.length} item{allItems.length === 1 ? "" : "s"} from this seller{hasSold ? ` · ${due.soldCount} sold` : ""}</p>}
                  <p data-testid="cart-seller-total" className="text-xl font-extrabold tabular-nums text-primary sm:text-2xl">${(dueCents / 100).toFixed(2)}</p>
                </header>
                <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
                  <div className="min-w-0 space-y-3">
                    {isIntl && (
                      <div>
                        <IntlWarningBanner buyerCountry={buyerCountry} sellerCountry={sellerCountry} variant="full" />
                        <p className="mt-1 text-xs text-amber-300/90">{tx("A 4% International Processing Fee is itemized in the total.")}</p>
                      </div>
                    )}
                    {allItems.map((o) => { const isSold = soldIds.has(o.id); const offer = offers.byOrderId[o.id]; const vaultOffer = vaultOffers.byOrderId[o.id]; return (
                      <div key={o.id} data-testid={isSold ? "cart-item-sold" : "cart-item"} className={`rounded-xl p-3 ${isSold ? "bg-destructive/10 ring-1 ring-destructive/40" : "bg-muted/40"}`}>
                        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 sm:gap-4">
                          <button type="button" data-testid="cart-item-open" onClick={() => setInspectId(o.id)} aria-label={`View details for ${o.title ?? "this item"}`} className="shrink-0 self-start rounded-lg focus-visible:outline-2 focus-visible:outline-primary">
                            {o.item_image_url ? <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" className={`h-24 w-24 rounded-lg bg-muted object-cover sm:h-28 sm:w-28 ${isSold ? "opacity-50 grayscale" : ""}`} /> : <span className="grid h-24 w-24 place-items-center rounded-lg bg-muted sm:h-28 sm:w-28"><Package className="h-8 w-8 text-muted-foreground" /></span>}
                          </button>
                          <div className="flex min-w-0 flex-col">
                            <button type="button" onClick={() => setInspectId(o.id)} className={`line-clamp-2 max-w-full text-left text-sm font-semibold leading-5 underline-offset-2 hover:underline sm:text-base sm:leading-6 ${isSold ? "text-muted-foreground line-through" : ""}`}>{o.title}</button>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {offer && !isSold && <span data-testid="cart-accepted-offer" className="rounded bg-primary/15 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-primary">{tx("Accepted Offer · Reserved for you")}</span>}
                              {vaultOffer && <span data-testid="cart-vault-offer" className="rounded bg-primary/15 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-primary">{tx("Accepted Vault Offer · Reserved for you")}</span>}
                              {isSold && <span className="rounded bg-destructive px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-destructive-foreground">{tx("Sold")}</span>}
                              {(o.quantity ?? 1) > 1 && <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Qty {o.quantity}</span>}
                            </div>
                            <p className={`mt-1.5 text-sm text-muted-foreground ${isSold ? "line-through" : ""}`}>
                              {discounts[o.id] ? <>
                                <span className="line-through">${Number(discounts[o.id].original_amount).toFixed(2)}</span>{" "}
                                <span className="text-lg font-extrabold tabular-nums text-foreground">${Number(o.amount).toFixed(2)}</span>{" "}
                                <span className="rounded bg-primary/15 px-1 text-xs font-bold text-primary">−${Number(discounts[o.id].discount_amount).toFixed(2)} {discounts[o.id].code}</span>
                              </> : offer ? <>
                                <span data-testid="cart-offer-price" className="text-lg font-extrabold tabular-nums text-foreground">${(orderItemCents(o) / 100).toFixed(2)}</span>
                                {offer.listPriceCents != null && <span data-testid="cart-offer-list-price"> · was <span className="line-through">${(offer.listPriceCents / 100).toFixed(2)}</span></span>}
                              </> : <span className="text-lg font-extrabold tabular-nums text-foreground">${(orderItemCents(o) / 100).toFixed(2)}</span>}
                            </p>
                            {!(offer && !isSold) && (
                              <div className="mt-auto pt-2">
                                {vaultOffer && !isSold ? <span className="text-xs font-semibold text-muted-foreground">{tx("Held for you")}</span>
                                  : <button onClick={() => removeItem(o.id)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-bold ${isSold ? "bg-destructive text-destructive-foreground" : "border border-border text-foreground hover:bg-muted"}`} aria-label={isSold ? `Remove sold item ${o.title}` : `Remove ${o.title ?? "item"}`}><X className="h-3.5 w-3.5" />{tx("Remove")}</button>}
                              </div>
                            )}
                          </div>
                        </div>
                        {offer && !isSold && (
                          <AcceptedOfferCard viewer="buyer" offerId={null} showTotal={false} listedCents={offer.listPriceCents ?? offer.offerCents} agreedCents={offer.offerCents} payBy={offer.payBy ?? null} onExpire={() => void load()}>
                            <div className="grid grid-cols-2 gap-2">
                              <button data-testid="cart-offer-pay" disabled={hasSold} onClick={openPay} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"><CreditCard className="h-4 w-4" />{tx("Pay Now")}</button>
                              {offer.listingId
                                ? <button data-testid="cart-cancel-offer" disabled={cancelling === offer.listingId} onClick={() => cancelAccepted(offer.listingId as string, o.title ?? "this item")} className="min-h-11 rounded-lg border border-border px-3 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-60">{cancelling === offer.listingId ? tx("Cancelling…") : tx("Cancel Offer")}</button>
                                : <span className="grid min-h-11 place-items-center text-xs font-semibold text-muted-foreground">{tx("Held for you")}</span>}
                            </div>
                          </AcceptedOfferCard>
                        )}
                        {vaultOffer?.payBy && !isSold && <div className="mt-3 rounded-xl border border-primary/40 bg-primary/5 p-3"><TimeBar deadline={vaultOffer.payBy} start={new Date(Date.parse(vaultOffer.payBy) - OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString()} label="Time left to pay" onExpire={() => void load()} testId="cart-vault-time" /><p className="mt-2 text-xs text-muted-foreground">{tx("If you do not pay in time, the items are released and you are not charged.")}</p></div>}
                      </div>
                    ); })}
                    {items.length > 0 && <CartCoupon orderIds={items.map((o) => o.id)} applied={items.some((o) => discounts[o.id])} onApplied={load} />}
                  </div>
                  <aside className="space-y-3 lg:sticky lg:top-4" aria-label={tx("Order summary")}>
                    {items.length === 0 ? null : isIntl || isLiveGroup ? (
                      <ShippingEstimator
                        quoteFor={{ kind: "orders", orderIds: items.map((o) => o.id) }}
                        presetKey={items.length > 3 ? "small_box" : "bubble"}
                        buyerCountry={buyerCountry}
                        subtotalUsd={total}
                        compact
                      />
                    ) : null}
                    {items.length > 0 && (
                      <div data-testid="cart-summary" className="space-y-2 rounded-xl bg-muted/40 p-4 text-sm">
                        <h3 className="text-base font-bold">{tx("Order summary")}</h3>
                        <div className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span>{tx("Items")}</span>
                          <span data-testid="cart-items-amount" className="tabular-nums text-foreground">${(due.itemsCents / 100).toFixed(2)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-muted-foreground">
                          <span>{!isIntl && !isLiveGroup && items.length > 1 ? tx("Combined shipping · {{count}} items, one package", { count: items.length }) : tx("Shipping")}</span>
                          <span data-testid="cart-shipping-amount" className="tabular-nums text-foreground">{isIntl || isLiveGroup ? `$${(due.shippingCents / 100).toFixed(2)}` : due.shippingCents > 0 ? `$${(due.shippingCents / 100).toFixed(2)}` : tx("Free")}</span>
                        </div>
                        {quote ? <>
                          {quote.lines.filter((l) => l.key === "insurance" || l.key === "platform_fee" || l.key === "intl_fee").map((l) => (
                            <div key={l.key} className="flex items-center justify-between gap-2 text-muted-foreground"><span>{tx(l.label)}</span><span className="tabular-nums text-foreground">${(l.cents / 100).toFixed(2)}</span></div>
                          ))}
                          <div className="flex items-center justify-between gap-2 text-muted-foreground">
                            <span>{tx(buyerFeeLineName(feeLabel))}{quote.sellerPaysProcessing ? (isRetail ? " (paid by PullBid Live)" : " (paid by the seller)") : ""}</span>
                            <span data-testid="cart-processing-amount" className="tabular-nums text-foreground">${(quote.processingFeeCents / 100).toFixed(2)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-muted-foreground">
                            <span>Sales tax</span>
                            <span data-testid="cart-tax-amount" className="tabular-nums text-foreground">{quote.taxCents == null ? (addressOk ? "Shown at payment" : "Add address") : `$${(quote.taxCents / 100).toFixed(2)}`}</span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-foreground">
                            <span className="text-base font-bold">{quote.taxCents == null ? "Total before tax" : "Total"}</span>
                            <span data-testid="cart-total-amount" className="text-xl font-extrabold tabular-nums">${(quote.totalCents / 100).toFixed(2)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">{quote.taxNote ?? tx("This is the amount the payment page charges. Optional shipping insurance, if you add it there, is listed before you pay.")}</p>
                        </> : <>
                          {platformFeeCents > 0 && <div className="flex items-center justify-between gap-2 text-muted-foreground"><span>Platform fee</span><span className="tabular-nums text-foreground">${(platformFeeCents / 100).toFixed(2)}</span></div>}
                          {intlFeeCents > 0 && <div className="flex items-center justify-between gap-2 text-muted-foreground"><span>International processing (4%)</span><span className="tabular-nums text-foreground">${(intlFeeCents / 100).toFixed(2)}</span></div>}
                          <div className="flex items-center justify-between gap-2 text-muted-foreground">
                            <span>Sales tax</span>
                            <span className="tabular-nums text-foreground">{addressOk ? tx("Shown at payment") : tx("Add address")}</span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-foreground">
                            <span className="text-base font-bold">{tx("Total before tax")}</span>
                            <span className="text-xl font-extrabold tabular-nums">${(estTotalCents / 100).toFixed(2)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {isLiveGroup ? tx("Live show fees and card processing are itemized on the payment page before you pay.") : SELLER_PAYS_PROCESSING ? tx("No card processing fee is added for buyers on Marketplace and Vault purchases. Every part of the total is listed before you pay.") : tx("The card processing fee is itemized on the payment page before you pay.")}
                          </p>
                        </>}
                      </div>
                    )}
                    <button
                      disabled={hasSold || items.length === 0}
                      data-testid="cart-checkout"
                      onClick={openPay}
                      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-bold text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"
                    >
                      <CreditCard className="h-5 w-5" />
                      {hasSold ? tx("Remove sold items to check out") : addressOk ? `${hasOffer ? tx("Pay Now") : tx("Checkout")} $${(dueCents / 100).toFixed(2)}` : tx("Add shipping address to check out")}
                    </button>
                  </aside>
                </div>
              </section>
            );
          })}
        </div>

        <CartProductDetails
          order={inspectId ? orders.find((o) => o.id === inspectId) ?? null : null}
          acceptedOffer={inspectId ? offers.byOrderId[inspectId] ?? null : null}
          onClose={() => setInspectId(null)}
        />

        {checkoutSeller && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
            onClick={() => setCheckoutSeller(null)}
          >
            <div
              className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-card sm:max-h-[88dvh] sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-3">
                <h2 className="text-lg font-bold">Checkout</h2>
                <button
                  onClick={() => setCheckoutSeller(null)}
                  className="rounded-full bg-muted p-2"
                  aria-label="Close checkout"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div
                className="flex-1 overflow-y-auto overscroll-contain px-4 pt-3"
                style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))", WebkitOverflowScrolling: "touch" }}
              >
                {(cartGroupIsRetail(checkoutSeller) ? "US" : sellerCountries[cartGroupSeller(checkoutSeller)] || "US") !== buyerCountry && (
                  <div className="mb-3">
                    <IntlWarningBanner buyerCountry={buyerCountry} sellerCountry={sellerCountries[cartGroupSeller(checkoutSeller)] || "US"} variant="full" />
                  </div>
                )}
                <ul aria-label="Items in this payment" className="mb-3 space-y-1.5">
                  {checkoutItems.map((o) => (
                    <li key={o.id}>
                      <button type="button" data-testid="checkout-item-open" onClick={() => setInspectId(o.id)} className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted/40 p-2 text-left hover:bg-muted">
                        {o.item_image_url ? <StorageImage src={recordMediaReference("order",o.id,"item_image_url")} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <span className="grid h-16 w-16 place-items-center rounded-lg bg-muted"><Package className="h-5 w-5 text-muted-foreground" /></span>}
                        <span className="min-w-0"><span className="line-clamp-2 text-sm font-semibold">{o.title}</span><span className="block text-sm text-muted-foreground">${(orderItemCents(o) / 100).toFixed(2)}{offers.byOrderId[o.id] ? " · accepted offer" : ""}</span></span>
                        <span className="text-[11px] font-bold text-primary">{tx("Details")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mb-3">
                  <InsuranceOption
                    orderIds={checkoutOrderIds}
                    subtotalCents={Math.round(checkoutSubtotal * 100)}
                    onChange={(fee) => setInsuranceFeeCents(fee)}
                  />
                </div>
                <div className="mb-3"><RealPaymentWarning sellerId={cartGroupSeller(checkoutSeller)} viewerId={user?.id} live={QUOTE_ENV === "live"} /></div>
                <StripeCheckout
                  sellerId={cartGroupSeller(checkoutSeller)}
                  subtotalCents={Math.round(checkoutSubtotal * 100) + insuranceFeeCents}
                  orderIds={checkoutOrderIds}
                  onSuccess={() => { setInsuranceFeeCents(0); handlePaymentSuccess(checkoutSeller); }}
                />
              </div>
            </div>
          </div>
        )}

      </div>
    </AppShell>
  );
}
