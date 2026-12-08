import { PageTitle } from "@/components/PageKit";
import { ShoppingBag as HeroIcon } from "lucide-react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS } from "@/lib/orderAddresses";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { ShoppingBag, CreditCard, Package, X, MapPin, AlertTriangle, ArrowLeft } from "lucide-react";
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
import { calculateOrderTaxCents, salesTaxRate } from "@/lib/salesTax";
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

/** Test checkout already uses the seller-paid card processing rule; real payments switch when the owner releases it. */
const SELLER_PAYS_PROCESSING = String(import.meta.env["VITE_PAYMENTS_CLIENT_TOKEN"] ?? "").startsWith("pk_test_");

export const Route = createFileRoute("/cart")({ component: Cart, head: () => ({ meta: [
  { title: "Your cart — PullBid Live" }, { name: "description", content: "Review and securely pay for your PullBid Live collectible orders." },
  { property: "og:title", content: "Your cart — PullBid Live" }, { property: "og:description", content: "Your collectible orders and secure checkout." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }) });

/** A short stable name for a set of listing ids, so the live subscription restarts when the set changes. */
const cartKeyHash = (key: string) => { let h = 5381; for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0; return h.toString(36); };

function Cart() {
  const router = useRouter();
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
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
    if (synced?.acceptedOffers) setOffers(synced.acceptedOffers);
    if (synced?.vaultOffers) setVaultOffers(synced.vaultOffers);
    if (synced?.availabilityKnown) {
      const next = new Set(synced.soldOrderIds);
      // Tell the buyer once when an item they were about to pay for has just been bought by someone else.
      if ([...next].some((id) => !soldSeen.current.has(id))) toast.error(CART_SOLD_MESSAGE);
      soldSeen.current = next;
      setSoldIds(next);
    }
    const { data } = await supabase.from("orders")
      .select(ORDER_MEMBER_COLUMNS as "*")
      .eq("buyer_id", user.id)
      .eq("payment_status", "awaiting_payment")
      .order("created_at", { ascending: false });
    setOrders(data || []);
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
    if (checkoutSeller && orders.some((o) => o.seller_id === checkoutSeller && soldIds.has(o.id))) setCheckoutSeller(null);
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
      const k = o.seller_id as string;
      (m[k] = m[k] || []).push(o);
    }
    return m;
  }, [orders]);

  async function handlePaymentSuccess(sellerId: string) {
    const ids = (groups[sellerId] || []).map((o) => o.id);
    toast.success(`Paid ${ids.length} item${ids.length === 1 ? "" : "s"} — confirming…`);
    setCheckoutSeller(null);
    // Webhook marks orders paid. Poll briefly for confirmation.
    setTimeout(load, 1500);
    setTimeout(load, 4000);
  }

  async function removeItem(orderId: string) {
    const { error } = await supabase.from("orders").delete().eq("id", orderId).eq("payment_status", "awaiting_payment");
    if (error) return toast.error(error.message);
    toast.success("Removed");
    load();
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">My Cart</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in to view your cart.</p>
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
      <div className="px-4 py-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            onClick={() => {
              // Prefer browser back; fall back to home if there's no history entry.
              if (typeof window !== "undefined" && window.history.length > 1) {
                router.history.back();
              } else {
                router.navigate({ to: "/" });
              }
            }}
            className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted/80"
            aria-label="Back"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <Link
            to="/"
            className="inline-flex items-center gap-1 rounded-full bg-muted p-2 text-foreground hover:bg-muted/80"
            aria-label="Close cart"
          >
            <X className="h-4 w-4" />
          </Link>
        </div>
        <div className="pb-hero mb-3 flex items-center justify-between gap-2 p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="primary" title={<>My Cart</>} />
          <WatchTutorial routePath="/cart" label="Checkout help" />
        </div>
        <p className="mb-4 text-xs text-muted-foreground">Pay once per seller — combined shipping is already applied.</p>


        <div className="mb-3"><BuyerRestrictionBanner /></div>



        {Object.keys(groups).length === 0 && offers.needAddress.length === 0 && (
          <div className="rounded-xl bg-card p-8 text-center">
            <Package className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">No items waiting to pay.</p>
            <Link to="/live" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Browse live</Link>
          </div>
        )}

        {(Object.keys(groups).length > 0 || offers.needAddress.length > 0) && !addressOk && (
          <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <div className="flex-1 text-xs">
                <p className="font-bold text-amber-700 dark:text-amber-300">Add a shipping address to check out</p>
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
              <span className="truncate"><span className="font-bold">Ship to:</span> {buyerAddress.full_name}, {buyerAddress.address_line1}, {buyerAddress.address_city} {buyerAddress.address_state} {buyerAddress.address_zip} {buyerAddress.address_country}</span>
            </div>
            <Link to="/settings" className="shrink-0 font-bold text-primary">Change</Link>
          </div>
        )}

        {vaultOffers.needAddress.map((w) => (
          <div key={w.offerId} data-testid="cart-vault-offer-needs-address" className="pb-panel mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{w.title}</p>
              <p className="text-[11px] text-muted-foreground"><span className="font-bold text-foreground">${(w.agreedCents / 100).toFixed(2)}</span>{w.payBy && <> · pay by {new Date(w.payBy).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</>}</p>
            </div>
            <button onClick={() => setShowAddressForm(true)} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground">Add address to pay</button>
          </div>
        ))}

        {offers.needAddress.map((w) => (
          <div key={w.listingId} data-testid="cart-offer-needs-address" className="pb-panel mb-3 flex items-center gap-2 p-3">
            {w.imageUrl && <img src={w.imageUrl} alt={w.title} className="h-12 w-12 shrink-0 rounded object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{w.title}</p>
              <p className="mt-0.5 inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-primary">Accepted Offer</p>
              <p className="text-[11px] text-muted-foreground"><span className="font-bold text-foreground">${(w.offerCents / 100).toFixed(2)}</span>{w.listPriceCents != null && <> · was listed at <span className="line-through">${(w.listPriceCents / 100).toFixed(2)}</span></>}</p>
            </div>
            <button onClick={() => setShowAddressForm(true)} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground">Add address to pay</button>
          </div>
        ))}

        {orders.some((o) => soldIds.has(o.id)) && (
          <div role="alert" data-testid="cart-sold-alert" className="mb-3 flex items-start gap-2 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="font-bold text-destructive">{CART_SOLD_MESSAGE}</p>
              <p className="mt-0.5 text-muted-foreground">Sold items are not charged. Remove them to check out the rest of your cart.</p>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {Object.entries(groups).map(([sellerId, allItems]) => {
            const due = payableCartTotals(allItems, soldIds);
            const items = due.payable;
            const hasSold = due.soldCount > 0;
            const total = due.totalCents / 100;
            const sellerCountry = sellerCountries[sellerId] || "US";
            const isIntl = sellerCountry !== buyerCountry;
            const subtotalCents = due.totalCents;
            const merchCents = items.reduce((a, o) => a + Math.max(0, Math.round(Number(o.amount || 0) * 100) - Math.round(Number(o.shipping_amount || 0) * 100)), 0);
            const isLiveGroup = items.some((o) => !!o.stream_id);
            // Live fees depend on the buyer's payment count in the show; the exact amount is shown at payment.
            const platformFeeCents = isLiveGroup ? 0 : marketplaceBuyerPlatformFeeCents(merchCents);
            const intlFeeCents = isIntl ? Math.round(subtotalCents * INTL_PROCESSING_FEE_RATE) : 0;
            const taxCents = items.reduce((sum, order) => {
              const shippingCents = Math.round(Number(order.shipping_amount || 0) * 100);
              const itemCents = Math.max(0, Math.round(Number(order.amount || 0) * 100) - shippingCents);
              return sum + calculateOrderTaxCents(itemCents, shippingCents, buyerAddress?.address_country, buyerAddress?.address_state);
            }, 0);
            const taxRatePct = (salesTaxRate(buyerAddress?.address_country, buyerAddress?.address_state) * 100).toFixed(2);
            const estTotalCents = subtotalCents + platformFeeCents + intlFeeCents + taxCents;
            const dueNow = (items.length > 0 ? estTotalCents : 0) / 100;
            return (
              <div key={sellerId} className="pb-panel p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-bold">{allItems.length} item{allItems.length === 1 ? "" : "s"} from this seller{hasSold ? ` · ${due.soldCount} sold` : ""}</p>
                  <p data-testid="cart-seller-total" className="text-base font-extrabold text-primary">${dueNow.toFixed(2)}</p>
                </div>
                {isIntl && (
                  <div className="mb-2">
                    <IntlWarningBanner buyerCountry={buyerCountry} sellerCountry={sellerCountry} variant="full" />
                    <p className="mt-1 text-[11px] text-amber-300/90">A 4% International Processing Fee will be itemized at checkout.</p>
                  </div>
                )}
                <div className="space-y-2">
                  {allItems.map((o) => { const isSold = soldIds.has(o.id); const offer = offers.byOrderId[o.id]; return (
                    <div key={o.id} data-testid={isSold ? "cart-item-sold" : "cart-item"} className={`flex items-center gap-2 rounded-lg p-2 ${isSold ? "bg-destructive/10 ring-1 ring-destructive/40" : "bg-muted/40"}`}>
                      <button type="button" data-testid="cart-item-open" onClick={() => setInspectId(o.id)} aria-label={`View details for ${o.title ?? "this item"}`} className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-primary">
                        {o.item_image_url ? <img src={o.item_image_url} alt="" className={`h-12 w-12 rounded object-cover ${isSold ? "opacity-50 grayscale" : ""}`} /> : <span className="grid h-12 w-12 place-items-center rounded bg-muted"><Package className="h-5 w-5 text-muted-foreground" /></span>}
                      </button>
                      <div className="min-w-0 flex-1">
                        <button type="button" onClick={() => setInspectId(o.id)} className={`block max-w-full truncate text-left text-xs font-semibold underline-offset-2 hover:underline ${isSold ? "text-muted-foreground line-through" : ""}`}>{o.title}</button>
                        {offer && !isSold && <p data-testid="cart-accepted-offer" className="mt-0.5 inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-primary">Accepted Offer</p>}
                        {vaultOffers.byOrderId[o.id] && <p data-testid="cart-vault-offer" className="mt-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"><span className="mr-1 inline-block rounded bg-primary/15 px-1.5 py-0.5 font-black uppercase tracking-wide text-primary">Accepted Vault Offer</span>{vaultOffers.byOrderId[o.id]!.payBy ? `Pay by ${new Date(vaultOffers.byOrderId[o.id]!.payBy!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} or the items are released` : ""}</p>}
                        {isSold && <p className="mt-0.5 inline-block rounded bg-destructive px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-destructive-foreground">Sold</p>}
                        <p className={`text-[11px] text-muted-foreground ${isSold ? "line-through" : ""}`}>
                          {(o.quantity ?? 1) > 1 && <span>Qty {o.quantity} · </span>}
                          {discounts[o.id] ? <>
                            <span className="line-through">${Number(discounts[o.id].original_amount).toFixed(2)}</span>{" "}
                            <span className="font-bold text-foreground">${Number(o.amount).toFixed(2)}</span>{" "}
                            <span className="rounded bg-primary/15 px-1 font-bold text-primary">−${Number(discounts[o.id].discount_amount).toFixed(2)} {discounts[o.id].code}</span>
                          </> : offer ? <>
                            <span data-testid="cart-offer-price" className="font-bold text-foreground">${(orderItemCents(o) / 100).toFixed(2)}</span>
                            {offer.listPriceCents != null && <span data-testid="cart-offer-list-price"> · was listed at <span className="line-through">${(offer.listPriceCents / 100).toFixed(2)}</span></span>}
                            {offer.payBy && <span data-testid="cart-offer-pay-by" className="block font-semibold text-amber-600 dark:text-amber-400">Pay by {new Date(offer.payBy).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} or this offer is released</span>}
                          </> : <>${Number(o.amount).toFixed(2)}</>}
                        </p>
                      </div>
                      {offer && !isSold ? (offer.listingId
                        ? <button data-testid="cart-cancel-offer" disabled={cancelling === offer.listingId} onClick={() => cancelAccepted(offer.listingId as string, o.title ?? "this item")} className="min-h-9 shrink-0 rounded-lg border border-border px-3 text-[11px] font-bold text-foreground hover:bg-muted disabled:opacity-60">{cancelling === offer.listingId ? "Cancelling…" : "Cancel offer"}</button>
                        : <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">Held for you</span>) : <button onClick={() => removeItem(o.id)} className={isSold ? "min-h-9 shrink-0 rounded-lg bg-destructive px-3 text-[11px] font-bold text-destructive-foreground" : "rounded-full p-1.5 hover:bg-muted"} aria-label={isSold ? `Remove sold item ${o.title}` : "Remove"}>
                        {isSold ? "Remove" : <X className="h-3.5 w-3.5" />}
                      </button>}
                    </div>
                  ); })}
                </div>
                {items.length > 0 && <CartCoupon orderIds={items.map((o) => o.id)} applied={items.some((o) => discounts[o.id])} onApplied={load} />}
                {items.length === 0 ? null : isIntl || items.some((o) => !!o.stream_id) ? (
                  <div className="mt-2">
                    <ShippingEstimator
                      quoteFor={{ kind: "orders", orderIds: items.map((o) => o.id) }}
                      presetKey={items.length > 3 ? "small_box" : "bubble"}
                      buyerCountry={buyerCountry}
                      subtotalUsd={total}
                      compact
                    />
                  </div>
                ) : (() => {
                  const shipCents = items.reduce((a, o) => a + Math.round(Number(o.shipping_amount || 0) * 100), 0);
                  return (
                    <div className="mt-2 flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-[11px]">
                      <span className="text-muted-foreground">Combined shipping{items.length > 1 ? ` · ${items.length} items, one package` : ""}</span>
                      <span className="font-semibold text-foreground">{shipCents > 0 ? `$${(shipCents / 100).toFixed(2)}` : "Free"}</span>
                    </div>
                  );
                })()}
                {items.length > 0 && (() => {
                  return (
                    <div className="mt-3 space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-[11px]">
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>Items</span>
                        <span data-testid="cart-items-amount">${(due.itemsCents / 100).toFixed(2)}</span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>Shipping</span>
                        <span data-testid="cart-shipping-amount">{isIntl || isLiveGroup ? `$${(due.shippingCents / 100).toFixed(2)}` : due.shippingCents > 0 ? `$${(due.shippingCents / 100).toFixed(2)}` : "Free"}</span>
                      </div>
                      {platformFeeCents > 0 && (
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Platform fee</span>
                          <span>${(platformFeeCents / 100).toFixed(2)}</span>
                        </div>
                      )}
                      {intlFeeCents > 0 && (
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>International processing (4%)</span>
                          <span>${(intlFeeCents / 100).toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>Sales tax{taxCents > 0 ? ` (${taxRatePct}%)` : ""}</span>
                        <span>{taxCents > 0 ? `$${(taxCents / 100).toFixed(2)}` : addressOk ? "$0.00" : "Add address"}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between border-t border-border/60 pt-1 text-foreground">
                        <span className="font-semibold">Estimated total</span>
                        <span className="font-bold">${(estTotalCents / 100).toFixed(2)}</span>
                      </div>
                      <p className="pt-0.5 text-[10px] text-muted-foreground/80">
                        {SELLER_PAYS_PROCESSING && !isLiveGroup ? "No card processing fee is added for buyers on Marketplace and Vault purchases. Every part of the total is listed at checkout." : "The card processing fee is added at checkout, where every part of the total is listed."}
                      </p>
                    </div>
                  );
                })()}
                <button
                  disabled={hasSold}
                  onClick={() => addressOk ? setCheckoutSeller(sellerId) : setShowAddressForm(true)}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"
                >
                  <CreditCard className="h-4 w-4" />
                  {hasSold ? "Remove sold items to check out" : addressOk ? `Checkout $${dueNow.toFixed(2)}` : "Add shipping address to check out"}
                </button>

              </div>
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
                {(sellerCountries[checkoutSeller] || "US") !== buyerCountry && (
                  <div className="mb-3">
                    <IntlWarningBanner buyerCountry={buyerCountry} sellerCountry={sellerCountries[checkoutSeller] || "US"} variant="full" />
                  </div>
                )}
                <ul aria-label="Items in this payment" className="mb-3 space-y-1.5">
                  {checkoutItems.map((o) => (
                    <li key={o.id}>
                      <button type="button" data-testid="checkout-item-open" onClick={() => setInspectId(o.id)} className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted/40 p-2 text-left hover:bg-muted">
                        {o.item_image_url ? <img src={o.item_image_url} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded bg-muted"><Package className="h-4 w-4 text-muted-foreground" /></span>}
                        <span className="min-w-0"><span className="block truncate text-xs font-semibold">{o.title}</span><span className="block text-[11px] text-muted-foreground">${(orderItemCents(o) / 100).toFixed(2)}{offers.byOrderId[o.id] ? " · accepted offer" : ""}</span></span>
                        <span className="text-[11px] font-bold text-primary">Details</span>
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
                <StripeCheckout
                  sellerId={checkoutSeller}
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
