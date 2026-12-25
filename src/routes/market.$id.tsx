import { PbHubComingSoon } from '@/components/PbHubComingSoon';
import { getPbHubPublicStatus } from '@/lib/pbHubLaunch.functions';
import { useQuery } from '@tanstack/react-query';
import { StorageImage } from '@/components/StorageMedia';
import { classifyShipItem, quoteShipping, shippingRuleLabel, resolveShipMode, resolveCardShip, resolveEnvelopeStiff } from "@/lib/shippingRules";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { isBulkLot, lotLabel, lotEachLabel } from "@/lib/bulkLots";
import { ListingFavoriteButton } from "@/components/ListingFavoriteButton";
import { SaveItemButton } from "@/components/SaveItemButton";
import { availabilityNotice, listingAvailability } from "@/lib/listingAvailability";
import { recordViewed } from "@/hooks/useActivityHistory";
import { getSavedSoldDetail } from "@/lib/listingFavorites.functions";
import { AppShell } from "@/components/AppShell";
import { VehicleComingSoon } from "@/components/VehicleComingSoon";
import { readsAsVehicle } from "@/lib/vehicleLock";
import { tx } from "@/lib/phase2Text";
import { salesPausedAnswer, withSalesPause } from "@/lib/listingPause";
import { useVehicleSales } from "@/hooks/useVehicleSales";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { RecommendedListings } from "@/components/RecommendedListings";
import { useCallback, useEffect, useState, useRef } from "react";
import { useHashHighlight } from "@/hooks/useHashHighlight";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { BoostListingPanel } from "@/components/BoostListingPanel";
import { ArrowLeft, MessageCircle, Timer, Pencil, ArrowLeftRight } from "lucide-react";
import { useAuthGate } from "@/hooks/useAuthGate";
import { ReportDialog } from "@/components/ReportDialog";
import { SellerBadge } from "@/components/SellerBadge";
import { toast } from "sonner";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { HeaderSearch } from "@/components/HeaderSearch";
import { BackButton } from "@/components/BackButton";
import { ListingSequenceNav } from "@/components/ListingSequenceNav";
import { useRealtimeTable } from "@/hooks/useRealtimeTable";
import { IntlWarningBanner, useIntlAck } from "@/components/InternationalShippingWarning";
import { InternationalBadge } from "@/components/InternationalBadge";
import { getIntlContext } from "@/lib/internationalShipping";
import { ShippingEstimator } from "@/components/ShippingEstimator";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { recordPolicyAcceptance } from "@/lib/policy.functions";
import { prepareAcceptedOfferOrder, prepareAuctionWinOrder } from "@/lib/acceptedOfferCheckout.functions";
import { auctionWin } from "@/lib/auctionWin";
import { sellerCounterOffer } from "@/lib/listingCounter.functions";
import { AcceptedOfferCard, NegotiationCard } from "@/components/NegotiationCard";
import { OFFER_PAY_WINDOW_MINUTES } from "@/lib/acceptedOfferRelease";
import { counterCheck, type OfferLength } from "@/lib/listingCounter";
import { OfferDurationPicker } from "@/components/OfferDurationPicker";
import { useServerFn } from "@tanstack/react-start";
import { ListingPickupOption, useListingPickupOnly } from "@/components/pickup/ListingPickupOption";
import { MoreFromSeller } from "@/components/MoreFromSeller";
import { ShareButton } from "@/components/ShareButton";
import { Button } from '@/components/ui/button';
import { detailReadState, detailRefreshState, type DetailReadState } from '@/lib/stabilization';
import { marketplaceMethods } from '@/lib/marketplaceMethods';
import { galleryWithPresentation, readPresentationCovers } from "@/lib/listingPresentation";
import { PresentationCoverLabel } from "@/components/PresentationCover";
import { CertificateVerification } from '@/components/CertificateVerification';
import { CERT_GRADERS, type CertificateGrader } from '@/lib/grading';

const listedCentsOf = (l: { buy_now_price?: unknown; price?: unknown }) => { const c = Math.round(Number(l.buy_now_price ?? 0) * 100) || Math.round(Number(l.price ?? 0) * 100); return c > 0 ? c : null; };
/** An accepted offer is paid within 3 hours of the moment the item was held for the buyer. */
const payByOf = (l: { closed_at?: string | null }) => (l.closed_at ? new Date(Date.parse(l.closed_at) + OFFER_PAY_WINDOW_MINUTES * 60_000).toISOString() : null);

export const Route = createFileRoute("/market/$id")({ component: ListingDetail, head: () => ({ meta: [{title:"Product details — PullBid Live"},{name:"description",content:"View product photos, details and available offers on PullBid Live."},{property:"og:title",content:"Product details — PullBid Live"},{property:"og:description",content:"View products and collectibles from PullBid Live sellers."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary_large_image"}] }) });

function fmtCountdown(ms: number) {
  if (ms <= 0) return "Ended";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${ss}s`;
  return `${m}m ${ss.toString().padStart(2, "0")}s`;
}

/** Each listing gets a fresh page: stepping to the previous or next one can never carry over a bid, an offer, a quantity or an open window. */
function ListingDetail() {
  const { id } = Route.useParams();
  return <ListingDetailPage key={id} />;
}

function ListingDetailPage() {
  const readHubStatus = useServerFn(getPbHubPublicStatus);
  const hubStatus = useQuery({ queryKey: ["pb-hub-public"], queryFn: () => readHubStatus(), retry: false, staleTime: 0 });
  const { id } = Route.useParams();
  const notifyActivity = useServerFn(notifyActivityFn);
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const vehiclesOpen = useVehicleSales();
  const { requireAuth } = useAuthGate();
  const [listing, setListing] = useState<any>(null);
  const [readState, setReadState] = useState<DetailReadState>('pending');
  const loadVersion = useRef(0);
  const savedDetail = useServerFn(getSavedSoldDetail);
  const [seller, setSeller] = useState<any>(null);
  const [bids, setBids] = useState<any[]>([]);
  const [offers, setOffers] = useState<any[]>([]);
  const [bidAmt, setBidAmt] = useState("");
  const [offerAmt, setOfferAmt] = useState("");
  const [offerExpiresInHours, setOfferExpiresInHours] = useState<number>(24);
  const [now, setNow] = useState(Date.now());
  const [photoIdx, setPhotoIdx] = useState(0);
  const [unpaidOrders, setUnpaidOrders] = useState(0);
  // True only when the database says new buying is paused until the seller accepts the updated agreements.
  const [salesPaused, setSalesPaused] = useState(false);
  const [qty, setQty] = useState(1);
  const [quotedShipUsd, setQuotedShipUsd] = useState<number | null>(null);
  const [cartMode, setCartMode] = useState<"buy" | "cart">("buy");
  const [sellerCountry, setSellerCountry] = useState<string>("US");


  useEffect(() => {
    if (!user) { setUnpaidOrders(0); return; }
    supabase.from("orders").select("id", { count: "exact", head: true })
      .eq("buyer_id", user.id).eq("payment_status", "awaiting_payment")
      .then(({ count }) => setUnpaidOrders(count ?? 0));
  }, [user?.id]);

  // shipping — pulled from buyer profile, never typed at checkout
  const [showShip, setShowShip] = useState(false);
  const [ship, setShip] = useState({ name: "", address: "", city: "", state: "", zip: "", country: "US" });

  // Load buyer's saved shipping address from their profile
  useEffect(() => {
    if (!user) return;
    supabase.from("profiles")
      .select("full_name,address_line1,address_city,address_state,address_zip,address_country")
      .eq("id", user.id).maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setShip({
          name: data.full_name || "",
          address: data.address_line1 || "",
          city: data.address_city || "",
          state: data.address_state || "",
          zip: data.address_zip || "",
          country: data.address_country || "US",
        });
      });
  }, [user?.id]);

  function profileAddressComplete() {
    return !!(ship.name && ship.address && ship.city && ship.state && ship.zip);
  }
  function ensureBuyerAddress(): boolean {
    if (!profileAddressComplete()) {
      toast.error("Add your shipping address in your profile before purchasing");
      nav({ to: "/profile" });
      return false;
    }
    return true;
  }

  // Intl ack hook — depends on ship/seller country state.
  const ackHook = useIntlAck(`listing-${id}`, ship.country, sellerCountry);
  const intlBlocked = ackHook.isIntl && (
    (Array.isArray(listing?.blocked_countries) && listing.blocked_countries.map((c: string) => c.toUpperCase()).includes((ship.country || "US").toUpperCase()))
    || (listing && listing.ships_internationally === false)
  );
  function gateIntl(action: () => void) {
    if (intlBlocked) { toast.error("Seller does not ship internationally to your country"); return; }
    ackHook.gate(action);
  }

  async function load(reset = false) {
    const version = ++loadVersion.current;
    setReadState(current => detailRefreshState(current, reset));
    if (reset) {
      setListing(null);
      setSeller(null); setBids([]); setOffers([]);
    }
    const read = await supabase.from("listings").select("*").eq("id", id).maybeSingle();
    let l: any = read.data;
    let error: unknown = read.error;
    if (!l && user) { try { l = await savedDetail({ data: { id } }); if (l) error = null; } catch (e) { error = e; } }
    if (version !== loadVersion.current) return;
    if (error || !l) {
      setReadState(detailReadState(l,error));
      setListing(null);
      setSeller(null); setBids([]); setOffers([]);
      return;
    }
    {
      const [{ data: sRows }, { data: bs }, { data: os }, { data: sc }, covers] = await Promise.all([
        (supabase.rpc as any)("public_profiles_by_ids", { _ids: [l.seller_id] }),
        l.saved_sold_detail ? Promise.resolve({ data: [] }) : supabase.from("listing_bids").select("*").eq("listing_id", id).order("created_at", { ascending: false }),
        l.saved_sold_detail ? Promise.resolve({ data: [] }) : supabase.from("offers").select("*").eq("listing_id", id).order("created_at", { ascending: false }),
        (supabase.rpc as any)("seller_country", { _seller_id: l.seller_id }),
        readPresentationCovers([l.id]).catch(() => ({} as Record<string, string>)),
      ]);
      const pause = await (supabase.rpc as any)("listing_sales_paused", { _listing: l.id }).then((r: any) => r, () => null);
      if (version !== loadVersion.current) return;
      setSalesPaused(salesPausedAnswer(pause));
      setListing(covers[l.id] ? { ...l, presentation_image_url: covers[l.id] } : l);
      if (l?.id && l.title) recordViewed(user?.id, { kind: "product", id: String(l.id), title: String(l.title), image: typeof l.image_url === "string" ? l.image_url : null });
      setReadState('ready');
      setSeller((sRows && sRows[0]) || null);
      setBids(bs || []);
      setOffers(os || []);
      setSellerCountry(((sc as any) || "US").toString().toUpperCase());
    }
  }
  useEffect(() => { void load(true); return () => {loadVersion.current++;}; }, [id,user?.id]);

  // Realtime: bid + offer + listing edits sync instantly across viewers
  useRealtimeTable({ name: `listing-${id}`, table: "listings", filter: `id=eq.${id}`, debounceMs: 150 }, () => load());
  useRealtimeTable({ name: `listing-bids-${id}`, table: "listing_bids", filter: `listing_id=eq.${id}`, debounceMs: 150 }, () => load());
  useRealtimeTable({ name: `listing-offers-${id}`, table: "offers", filter: `listing_id=eq.${id}`, debounceMs: 150 }, () => load());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Auto-notify seller once when their auction ends below reserve
  useEffect(() => {
    if (!listing || !user) return;
    if (user.id !== listing.seller_id) return;
    if (listing.auction_status !== "active") return;
    if (!listing.reserve_price || !listing.auction_ends_at) return;
    const ended = new Date(listing.auction_ends_at).getTime() <= Date.now();
    const belowReserve = Number(listing.current_bid || 0) < Number(listing.reserve_price);
    if (!ended || !belowReserve) return;
    const key = `notified-below-reserve-${listing.id}`;
    if (typeof window !== "undefined" && window.localStorage.getItem(key)) return;
    (async () => {
      await notifyActivity({ data: { event: "below_reserve_ended", listingId: listing.id } }).catch(() => null);
      window.localStorage.setItem(key, "1");
    })();
  }, [listing, user]);

  async function placeBid() {
    if (!requireAuth("place a bid")) return;
    if (!profile) return;
    if (unpaidOrders > 0) { toast.error("Pay your pending order before bidding"); nav({ to: "/orders" }); return; }
    const amt = Number(bidAmt);
    if (!amt || amt <= Number(listing.current_bid || 0)) return toast.error("Bid must be higher");
    if (listing.auction_ends_at && new Date(listing.auction_ends_at).getTime() <= Date.now()) return toast.error("Auction ended");
    gateIntl(async () => {
      const { error } = await (supabase.rpc as any)("place_listing_bid", { _listing_id: id, _amount: amt });
      if (error) return toast.error(error.message || "Could not place bid");
      void notifyActivity({ data: { event: "listing_bid", listingId: id } }).catch(() => {});
      setBidAmt(""); load(); toast.success("Bid placed");
    });
  }

  async function makeOffer() {
    if (!requireAuth("send an offer")) return;
    if (!profile) return;
    const amt = Number(offerAmt);
    if (!amt || amt <= 1) return toast.error("Offer must be more than $1");
    // Dedupe: same buyer can't repeat the same exact amount that's still pending
    const dup = offers.find((o) => o.buyer_id === profile.id && Number(o.amount) === amt && o.status === "pending");
    if (dup) return toast.error("You already offered that amount");
    gateIntl(async () => {
      const expiresAt = new Date(Date.now() + offerExpiresInHours * 3600 * 1000).toISOString();
      const { data: newOffer, error } = await supabase.from("offers").insert({
        listing_id: id, buyer_id: profile.id, buyer_username: profile.username, seller_id: listing.seller_id, amount: amt, expires_at: expiresAt,
      }).select("id").single();
      if (error) {
        if (error.message?.includes("greater than $1")) return toast.error("Offer must be more than $1");
        if (error.code === "23505") return toast.error("You already offered that amount");
        return toast.error(error.message);
      }
      if (newOffer?.id) void notifyActivity({ data: { event: "listing_offer", offerId: newOffer.id } }).catch(() => {});
      setOfferAmt(""); load(); toast.success("Offer sent");
    });
  }

  const prepareWinOrder = useServerFn(prepareAuctionWinOrder);
  const [payingWin, setPayingWin] = useState(false);
  async function payAuctionWin() {
    setPayingWin(true);
    try {
      const r = await prepareWinOrder({ data: { listingId: id } });
      if ("error" in r && r.error) { toast.error(r.error); if (r.needsAddress) nav({ to: "/settings" }); return; }
      if ("alreadyPaid" in r && r.alreadyPaid) { toast.success("This auction is already paid"); nav({ to: "/orders" }); return; }
      nav({ to: "/cart" });
    } finally { setPayingWin(false); }
  }
  const prepareOfferOrder = useServerFn(prepareAcceptedOfferOrder);
  const [payingOffer, setPayingOffer] = useState(false);
  async function payAcceptedOffer() {
    setPayingOffer(true);
    try {
      const r = await prepareOfferOrder({ data: { listingId: id } });
      if ("error" in r && r.error) return toast.error(r.error);
      if ("alreadyPaid" in r && r.alreadyPaid) { toast.success("This offer is already paid"); nav({ to: "/orders" }); return; }
      nav({ to: "/cart" });
    } finally { setPayingOffer(false); }
  }

  const pickupOnly = useListingPickupOnly(id, !!user);
  async function buyNow() {
    if (pickupOnly) { toast.error("This item is Local Pickup only. Use Pick up in person."); return; }
    if (!requireAuth("buy this item")) return;
    if (!profile) return;
    if (unpaidOrders > 0) { toast.error("Pay your pending order before buying"); nav({ to: "/orders" }); return; }
    if (!ensureBuyerAddress()) return;
    gateIntl(() => { setCartMode("buy"); setShowShip(true); });
  }

  async function addToCart() {
    if (pickupOnly) { toast.error("This item is Local Pickup only. Use Pick up in person."); return; }
    if (!requireAuth("add to cart")) return;
    if (!profile) return;
    if (!ensureBuyerAddress()) return;
    gateIntl(() => { setCartMode("cart"); setShowShip(true); });
  }

  async function placeOrder(amount: number, shippingAmount: number) {
    if (!ensureBuyerAddress()) return;
    const { error } = await supabase.from("orders").insert({
      listing_id: id, buyer_id: profile!.id, seller_id: listing.seller_id,
      title: listing.title, amount,
      shipping_amount: shippingAmount,
      quantity: qty,
      item_image_url: listing.image_url,
      status: "pending",
      payment_status: "awaiting_payment",
      ship_name: ship.name, ship_address: ship.address, ship_city: ship.city, ship_state: ship.state, ship_zip: ship.zip, ship_country: ship.country,
    });
    if (error) {
      if (error.message?.includes("inventory")) return toast.error(error.message);
      return toast.error(error.message);
    }
    void notifyActivity({ data: { event: "listing_order", listingId: id } }).catch(() => {});
    setShowShip(false);
    if (cartMode === "cart") {
      toast.success("Added to cart");
      nav({ to: "/cart" });
    } else {
      toast.success("Order placed!");
      nav({ to: "/cart" });
    }
  }

  const counterFn = useServerFn(sellerCounterOffer);
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterText, setCounterText] = useState("");
  const [counterHours, setCounterHours] = useState<OfferLength>(24);
  const [counterBusy, setCounterBusy] = useState(false);
  async function sendCounter(offerId: string, cents: number) {
    setCounterBusy(true);
    try {
      const res = await counterFn({ data: { offerId, cents, hours: counterHours } });
      if (res.ok) { toast.success(res.message || "Counteroffer sent."); setCounterFor(null); await load(); } else toast.error(res.message);
    } catch { toast.error("The counteroffer could not be sent. Nothing was changed."); }
    finally { setCounterBusy(false); }
  }
  async function respondOffer(o: any, status: "accepted" | "rejected") {
    if (status === "accepted") {
      if (marketplaceMethods(listing, bids.length, Date.now()).bidLocked) {
        return toast.error("This auction already has a bid, so it can only end through the auction. You can decline the offer.");
      }
      const { error } = await (supabase.rpc as any)("accept_listing_offer", { _offer_id: o.id });
      if (error) return toast.error(error.message || "Could not accept offer");
      recordPolicyAcceptance({ data: { context: "offer_accept", listingId: id, metadata: { amount: o.amount, buyer_id: o.buyer_id } } }).catch(() => {});
      void notifyActivity({ data: { event: "offer_response", offerId: o.id } }).catch(() => {});
      toast.success("Offer accepted — listing closed");
      load();
      return;
    }
    const { error: respondErr } = await supabase.from("offers").update({ status }).eq("id", o.id);
    if (respondErr) return toast.error(respondErr.message);
    void notifyActivity({ data: { event: "offer_response", offerId: o.id } }).catch(() => {});
    load();
  }

  async function acceptTopBidBelowReserve() {
    if (!listing?.top_bidder_id || !listing?.current_bid) return toast.error("No bids yet");
    await supabase.from("listings").update({ auction_status: "accepted_below_reserve" }).eq("id", id);
    void notifyActivity({ data: { event: "below_reserve_decision", listingId: id } }).catch(() => {});
    toast.success("Top bidder notified");
    load();
  }

  async function declineTopBidBelowReserve() {
    if (!listing) return;
    await supabase.from("listings").update({ auction_status: "declined_below_reserve" }).eq("id", id);
    if (listing.top_bidder_id) {
      void notifyActivity({ data: { event: "below_reserve_decision", listingId: id } }).catch(() => {});
    }
    toast.success("Bid declined");
    load();
  }

  // An offer notice opens this page at the offer itself: the seller's newest open offer, or the buyer's own.
  const offerTarget = useCallback((hash: string) => {
    if (hash !== "offer") return hash;
    if (user?.id && listing && user.id === listing.seller_id) {
      const open = offers.find((o) => o.status === "pending" || o.status === "countered") ?? offers[0];
      return open ? `offer-${open.id}` : null;
    }
    return "my-listing-offer";
  }, [offers, user?.id, listing]);
  useHashHighlight(readState === 'ready' && listing ? offers : null, offerTarget);
  if (listing?.channel === 'pb_store' && !hubStatus.data?.enabled) return <AppShell><PbHubComingSoon division="PB Store" /></AppShell>;
  if (readState !== 'ready' || !listing || listing.id !== id) return <div className="flex min-h-screen items-center justify-center bg-background px-4 text-center"><div aria-live="polite"><h1 className="text-xl font-bold">{readState === 'pending' ? 'Loading listing…' : readState === 'error' ? 'Listing could not be loaded' : 'Listing unavailable'}</h1>{readState !== 'pending' && <><p className="mt-2 text-sm text-muted-foreground">{readState === 'error' ? 'Please try again.' : 'This item is not available for public shopping.'}</p>{readState === 'error' && <Button className="mt-4" onClick={() => void load()}>Try again</Button>}<Button asChild variant="outline" className="mt-4 ml-2"><Link to="/market">Browse Marketplace</Link></Button></>}</div></div>;

  // Temporary Automotive Vehicle Lock: a vehicle opened by direct link shows the announcement and no way to buy, bid or offer.
  if (!vehiclesOpen && readsAsVehicle(listing)) return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <VehicleComingSoon />
        <p className="text-sm text-muted-foreground">{tx("This vehicle listing is not available yet.")}</p>
        <Link to="/marketplace/$department" params={{ department: "automotive" }} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">{tx("Shop automotive parts and accessories")}</Link>
      </div>
    </AppShell>
  );

  const galleryView = galleryWithPresentation(listing);
  const gallery = galleryView.entries;
  const shownPhotoIndex = Math.min(photoIdx, Math.max(gallery.length - 1, 0));
  const isSeller = user?.id === listing.seller_id;
  const methodState = withSalesPause(marketplaceMethods(listing, bids.length, now), salesPaused);
  const hasBuyNowPrice = methodState.buyPrice > 0;
  const type: string = listing.is_auction ? "auction" : hasBuyNowPrice ? "buy_now" : listing.accepts_offers ? "offer" : (listing.listing_type || "buy_now");
  const endsMs = listing.auction_ends_at ? new Date(listing.auction_ends_at).getTime() - now : 0;
  const auctionEnded = type === "auction" && !!listing.auction_ends_at && endsMs <= 0;
  const reserveMet = !listing.reserve_price || Number(listing.current_bid || 0) >= Number(listing.reserve_price);
  const priceDisplay = getListingPriceDisplay(listing);
  const closed = methodState.closed;
  const buyNowOpen = methodState.buyOpen;
  const methods = methodState.labels;

  return (
    <AppShell>
    <div className="mx-auto min-h-screen max-w-md bg-background pb-8">
      {ackHook.modal}
      <ListingSequenceNav id={id} />
      <div className="relative aspect-square bg-muted" data-listing-swipe-skip>
        {gallery.length ? <StorageImage src={gallery[shownPhotoIndex]} loading="eager" decoding="async" fetchPriority="high" className="h-full w-full object-contain" alt={shownPhotoIndex === galleryView.coverIndex ? `${listing.title} — AI presentation` : `${listing.title} — authentic item photo ${shownPhotoIndex + 1}`} /> : <div className="h-full w-full bg-gradient-to-br from-primary/20 to-accent" />}
        {shownPhotoIndex === galleryView.coverIndex && <PresentationCoverLabel />}
      </div>
      {gallery.length > 1 && <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3" role="list" aria-label="Item photos and presentation cover">{gallery.map((g, i) => <button key={g} type="button" role="listitem" aria-label={i === galleryView.coverIndex ? 'Show AI presentation cover' : `Show authentic photo ${i + 1}`} onClick={() => setPhotoIdx(i)} className={`h-14 w-14 shrink-0 overflow-hidden rounded-md ring-2 ${i === shownPhotoIndex ? "ring-primary" : "ring-transparent"}`}><StorageImage src={g} alt="" loading="lazy" className="h-full w-full object-cover" /></button>)}</div>}
      <div className="px-4 py-4">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <span className="min-w-0 flex-1 break-words">{listing.title}</span>
          <InternationalBadge enabled={listing.ships_internationally} />
          {(!listing.channel || listing.channel === "marketplace") && <ListingFavoriteButton listingId={listing.id} />}
          {listing.channel === "pb_store" && <SaveItemButton source="hub" itemId={listing.id} />}
          <ShareButton
            entity={{ kind: "listing", id: listing.id, title: listing.title, price: listing.buy_now_price ?? listing.current_bid ?? listing.starting_bid, image: listing.image_url }}
            variant="icon"
          />
        </h1>
        <div className="mt-1 flex items-center justify-between gap-2">
          <SellerBadge sellerId={listing.seller_id} username={seller?.username} avatarUrl={seller?.avatar_url} />
          {!isSeller && seller && (
            <div className="flex items-center gap-2">
              <Link to="/messages/$userId" params={{ userId: seller.id }} search={{ ctx: `listing:${listing.id}` }} className="flex items-center gap-1 text-xs font-semibold text-primary"><MessageCircle className="h-3 w-3" /> Message</Link>
              <ReportDialog targetType="listing" targetId={listing.id} targetLabel={listing.title} />
            </div>
          )}
          {isSeller && (
            <Link to="/my-listings" className="flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-xs font-bold">
              <Pencil className="h-3 w-3" /> Edit
            </Link>
          )}
        </div>
        {isSeller && <BoostListingPanel listingId={listing.id} sellerId={listing.seller_id} />}
        {seller?.username && <Link to="/seller/$username" params={{ username: seller.username }} className="mt-2 flex items-center justify-between rounded-xl bg-primary/10 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/15"><span>Seller: {seller.shop_name || `@${seller.username}`}</span><span>See all their items →</span></Link>}
        {listing.description && <p className="mt-3 text-sm">{listing.description}</p>}
        {listing.product_details?.grading_cert_number && CERT_GRADERS.includes(listing.product_details.grading_company as CertificateGrader) && <CertificateVerification value={{ grader: listing.product_details.grading_company, cert: listing.product_details.grading_cert_number }} />}
        {isBulkLot(listing.product_details) && <div className="mt-3 rounded-xl bg-primary/10 px-3 py-2 text-xs ring-1 ring-primary/20"><p className="font-bold text-primary">{lotLabel(listing.product_details)}</p><p className="mt-0.5 text-muted-foreground">Everything in this lot is sold together for one price{lotEachLabel(Number(listing.price ?? listing.buy_now_price), listing.product_details) ? ` — ${lotEachLabel(Number(listing.price ?? listing.buy_now_price), listing.product_details)}` : ''}.</p></div>}
        {listing.product_details && <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">{Object.entries(listing.product_details).filter(([key]) => !['photos','sale_format','lot_count'].includes(key)).map(([key,value]) => <div key={key}><dt className="capitalize text-muted-foreground">{key.replaceAll('_',' ')}</dt><dd>{String(value)}</dd></div>)}</dl>}

        {!isSeller && ackHook.isIntl && (
          <div className="mt-3">
            <IntlWarningBanner buyerCountry={ship.country} sellerCountry={sellerCountry} variant="full" />
            {intlBlocked && (
              <p className="mt-2 rounded-lg bg-destructive/10 p-2 text-[11px] font-semibold text-destructive">
                This seller does not ship internationally to {(ship.country || "US").toUpperCase()}.
              </p>
            )}
          </div>
        )}

        {methods.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {methods.map((m) => <span key={m} className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">{m}</span>)}
          </div>
        )}
        {closed && (
          <p className="mt-3 rounded-lg bg-muted p-2 text-center text-xs font-semibold">
            {availabilityNotice(listing, profile?.id) ?? "This listing is no longer available."}
          </p>
        )}
        {profile && listing.top_bidder_id === profile.id && Number(listing.sold_count ?? 0) < 1 && auctionWin(listing, now).ok && (
          <div className="mt-3 space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <p className="text-sm font-bold">You won this auction at ${Number(listing.current_bid || 0).toFixed(2)}</p>
            <p className="text-xs text-muted-foreground">Pay now to complete your purchase. Shipping and tax are shown before you pay.</p>
            <Button className="w-full" onClick={payAuctionWin} disabled={payingWin}>{payingWin ? "Preparing checkout…" : "Pay Now"}</Button>
          </div>
        )}
        {closed && listing.closed_by === "offer" && profile && listing.closed_winner_id === profile.id && (() => {
          const mine = offers.find((o) => o.buyer_id === profile.id && o.status === "accepted");
          return (
            <div id="my-listing-offer">
              <AcceptedOfferCard viewer="buyer" offerId={mine?.id ?? null} listedCents={listedCentsOf(listing)} agreedCents={mine ? Math.round(Number(mine.amount) * 100) : null} payBy={payByOf(listing)} onExpire={() => void load()}>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild variant="outline"><Link to="/offers" {...(mine ? { hash: `my-offer-${mine.id}` } : {})}>Cancel Offer</Link></Button>
                  <Button onClick={payAcceptedOffer} disabled={payingOffer}>{payingOffer ? "Preparing checkout…" : "Pay Now"}</Button>
                </div>
              </AcceptedOfferCard>
            </div>
          );
        })()}
        {closed && listing.closed_by === "offer" && isSeller && (() => {
          const held = offers.find((o) => o.status === "accepted");
          return held ? <AcceptedOfferCard viewer="seller" offerId={held.id} listedCents={listedCentsOf(listing)} agreedCents={Math.round(Number(held.amount) * 100)} payBy={payByOf(listing)} onExpire={() => void load()} /> : null;
        })()}
        <div className="mt-4 space-y-3 pb-panel p-4">
          {salesPaused && !closed && (isSeller ? (
            <div data-testid="sales-paused" role="status" className="rounded-lg bg-amber-500/10 p-3 text-xs">
              <p className="font-semibold text-amber-700 dark:text-amber-400">{tx("New purchases, bids and offers on this listing are paused until you accept the updated Seller Agreement.")}</p>
              <p className="mt-1 text-muted-foreground">{tx("Your listing, price, photos and stock are unchanged. It returns to sale as soon as you accept.")}</p>
              <Link to="/payouts" className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-primary px-3 font-bold text-primary-foreground">{tx("Review and accept")}</Link>
            </div>
          ) : (
            <p data-testid="sales-paused" role="status" className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">{tx("This seller is updating their selling agreement. New purchases, bids and offers on this item are paused for now. Please check back soon.")}</p>
          ))}
          {type === "auction" ? (
            <>
              <div>
                <p className="text-xs text-muted-foreground">Current Bid</p>
                <p className="text-2xl font-bold text-primary">{priceDisplay.kind === "price" ? priceDisplay.label : "—"}</p>
                {listing.reserve_price && (
                  <p className={`text-[10px] font-semibold ${reserveMet ? "text-primary" : "text-muted-foreground"}`}>
                    {reserveMet ? "✓ Reserve met" : `Reserve not met (min $${Number(listing.reserve_price).toFixed(0)})`}
                  </p>
                )}
                {listing.auction_ends_at && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-bold text-live">
                    <Timer className="h-3 w-3" /> {fmtCountdown(endsMs)}
                  </p>
                )}
              </div>
              {!isSeller && methodState.bidOpen && (
                <div className="flex gap-2">
                  <input aria-label="Your bid" type="number" placeholder="Your bid" value={bidAmt} onChange={(e) => setBidAmt(e.target.value)} className="min-w-0 flex-1 rounded-xl bg-input px-3 py-2.5 text-sm outline-none" />
                  <Button onClick={placeBid}>Bid</Button>
                </div>
              )}
              {auctionEnded && !closed && !reserveMet && isSeller && listing.auction_status === "active" && (
                <div className="rounded-lg bg-yellow-500/10 p-3 text-xs">
                  <p className="font-semibold text-yellow-600">Auction ended below your reserve.</p>
                  <p className="mt-1 text-muted-foreground">Top bid: ${Number(listing.current_bid || 0).toFixed(0)}. Accept it or let it expire.</p>
                  <div className="mt-2 flex gap-2">
                    <button onClick={acceptTopBidBelowReserve} className="flex-1 rounded-lg bg-primary py-2 font-bold text-primary-foreground">Accept</button>
                    <button onClick={declineTopBidBelowReserve} className="flex-1 rounded-lg bg-muted py-2 font-bold text-foreground">Decline</button>
                  </div>
                </div>
              )}
              {auctionEnded && !closed && !reserveMet && !isSeller && (
                <p className="rounded-lg bg-muted/40 p-2 text-[11px] text-muted-foreground">Reserve not met — waiting on seller.</p>
              )}
              {!isSeller && hasBuyNowPrice && !closed && (
                buyNowOpen ? (pickupOnly ? null :
                  <Button onClick={buyNow} variant="secondary" className="w-full">Buy Now for ${methodState.buyPrice.toFixed(2)}</Button>
                ) : !closed && !salesPaused && (
                  <p className="rounded-lg bg-muted/40 p-2 text-[11px] text-muted-foreground">Buy Now ended when bidding started.</p>
                )
              )}
              {!isSeller && hasBuyNowPrice && !closed && buyNowOpen && <ListingPickupOption listingId={listing.id} signedIn={!!user} />}
            </>

          ) : (() => {
            const totalQty = Number(listing.quantity ?? 1);
            const sold = Number(listing.sold_count ?? 0);
            const available = Math.max(0, totalQty - sold);
            const soldOut = available <= 0;
            return (
              <>
                <div>
                  <p className="text-xs text-muted-foreground">Price</p>
                  {priceDisplay.kind === "price" ? (
                    <p className="text-2xl font-bold text-primary">{priceDisplay.label}</p>
                  ) : priceDisplay.kind === "offer" ? (
                    <p className="text-2xl font-bold text-primary">Make Offer</p>
                  ) : priceDisplay.kind === "trade" ? (
                    <p className="text-2xl font-bold text-primary">Trade</p>
                  ) : (
                    <p className="text-2xl font-bold text-muted-foreground">—</p>
                  )}
                  <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
                    {soldOut ? <span className="text-destructive">Sold out</span> : listingAvailability(listing) === "reserved" ? <span data-testid="listing-reserved" className="text-amber-600 dark:text-amber-400">Reserved — sale pending</span> : closed ? null : `${available} available`}
                  </p>
                </div>
                {!isSeller && buyNowOpen && !soldOut && <ListingPickupOption listingId={listing.id} signedIn={!!user} />}
                {!isSeller && buyNowOpen && !soldOut && !pickupOnly && (
                  <>
                    {totalQty > 1 && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Qty</span>
                        <button onClick={() => setQty(Math.max(1, qty - 1))} className="rounded-lg bg-muted px-3 py-1 text-sm font-bold">−</button>
                        <span className="w-8 text-center text-sm font-bold">{qty}</span>
                        <button onClick={() => setQty(Math.min(available, qty + 1))} className="rounded-lg bg-muted px-3 py-1 text-sm font-bold">+</button>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button onClick={addToCart} className="flex-1 rounded-xl bg-muted py-3 text-sm font-bold">Add to Cart</button>
                      <button onClick={buyNow} className="flex-1 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground">Buy Now</button>
                    </div>
                    <FinalSaleNotice variant="compact" context="checkout" className="mt-2" />
                  </>
                )}
                {soldOut && !isSeller && (
                  <div className="rounded-lg bg-muted/40 p-2 text-center text-xs text-muted-foreground">This listing is sold out.</div>
                )}
              </>
            );
          })()}

          {!isSeller && methodState.tradeOpen && (
            <Button asChild variant="secondary" className="w-full"><Link to="/trades" search={{ to: listing.seller_id, card: listing.vault_card_id }}><ArrowLeftRight className="h-4 w-4" /> Propose a trade</Link></Button>
          )}
          {!isSeller && methodState.bidLocked && (!!listing.accepts_offers || !!listing.accepts_trades) && (
            <p className="rounded-lg bg-muted/40 p-2 text-[11px] text-muted-foreground">Offers and trades closed when bidding started. This item can now only be won in the auction.</p>
          )}
          {!isSeller && methodState.offerOpen && (
            <div className="border-t border-border pt-3">
              <p className="mb-2 text-xs text-muted-foreground">Make an offer</p>
              <div className="flex gap-2">
                <input aria-label="Your offer" type="number" placeholder="Your offer" value={offerAmt} onChange={(e) => setOfferAmt(e.target.value)} className="min-w-0 flex-1 rounded-xl bg-input px-3 py-2.5 text-sm outline-none" />
                <Button onClick={makeOffer} variant="secondary">Offer</Button>
              </div>
              <div className="mt-2">
                <p className="mb-1 text-[11px] font-semibold text-muted-foreground">Offer expires in</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {([1, 2, 6, 12, 24] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setOfferExpiresInHours(h)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${
                        offerExpiresInHours === h
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/40 hover:bg-muted"
                      }`}
                    >
                      {h}h
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Default 24h. Shorter windows push the seller to respond faster.
                </p>
              </div>
            </div>
          )}
        </div>

        {showShip && buyNowOpen && (() => {
          const itemPrice = methodState.buyPrice * qty;
          const manualShip = Number(listing.shipping_price || 0);
          const shipKind = classifyShipItem({ category: (listing as any).category, department: (listing as any).department, title: listing.title, gradingCompany: (listing as any).product_details?.grading_company ?? null, bulkLot: isBulkLot((listing as any).product_details) });
          const shipLine = { kind: shipKind, quantity: qty, valueCents: Math.round(itemPrice * 100), parcel: { weightOz: Number((listing as any).weight_oz) || undefined, lengthIn: Number((listing as any).length_in) || undefined, widthIn: Number((listing as any).width_in) || undefined, heightIn: Number((listing as any).height_in) || undefined } as any, mode: resolveShipMode((listing as any).product_details?.shipping_mode, Math.round(manualShip * 100)), flatCents: Math.round(manualShip * 100), cardShip: resolveCardShip((listing as any).product_details?.card_shipping, (listing as any).product_details?.shipping_mode), envelopeStiff: resolveEnvelopeStiff((listing as any).product_details?.envelope_stiff) };
          // Cards: the package (envelope or tracked mailer) comes from the rules, so quote the carrier for that package.
          const baseQuote = quoteShipping([shipLine]);
          const isCard = shipKind === "single_card";
          const cardEnvelope = isCard && baseQuote.packaging === "envelope" && /^(us|usa|united states)$/i.test(String(ship.country || "US").trim());
          const shipQuote = quoteShipping([shipLine], { carrierCents: !cardEnvelope && quotedShipUsd != null ? Math.round(quotedShipUsd * 100) : null });
          const shipPrice = shipQuote.buyerCents / 100;
          const total = itemPrice + shipPrice;
          return (
            <div className="mt-4 space-y-2 pb-panel p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">Ship to</p>
                <Link to="/profile" className="text-[11px] font-semibold text-primary">Edit in profile</Link>
              </div>
              <div className="rounded-lg bg-muted/40 p-3 text-xs leading-relaxed">
                <p className="font-semibold text-foreground">{ship.name}</p>
                <p className="text-muted-foreground">{ship.address}</p>
                <p className="text-muted-foreground">{ship.city}, {ship.state} {ship.zip}</p>
                <p className="text-muted-foreground">{ship.country}</p>
              </div>
              {!cardEnvelope && (
                <ShippingEstimator
                  quoteFor={(listing as any).id ? { kind: "listing", listingId: (listing as any).id } : null}
                  presetKey={isCard ? "bubble" : (listing as any).shipping_preset || "bubble"}
                  weightOz={isCard ? baseQuote.parcel.weightOz : (listing as any).weight_oz || undefined}
                  buyerCountry={ship.country}
                  buyerZip={ship.zip}
                  subtotalUsd={itemPrice}
                  onResolved={(r) => setQuotedShipUsd(r.amountUsd)}
                />
              )}
              <div className="rounded-lg bg-muted/50 p-2 text-xs space-y-1">
                <div className="flex justify-between"><span>Item{qty > 1 ? ` × ${qty}` : ""}</span><span>${itemPrice.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Shipping</span><span>{shipPrice > 0 ? `$${shipPrice.toFixed(2)}` : "Free"}</span></div>
                <p className="text-[10px] text-muted-foreground">{shippingRuleLabel(shipQuote)}. Buying more from this seller combines shipping in your cart.</p>
                <div className="flex justify-between font-bold pt-1 border-t border-border"><span>Total</span><span>${total.toFixed(2)}</span></div>
              </div>
              <button onClick={() => placeOrder(total, shipPrice)} className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground">
                {cartMode === "cart" ? "Add to Cart" : "Place Order"}
              </button>
            </div>
          );
        })()}

        {!isSeller && !closed && profile && (() => {
          const c = offers.find((o) => o.buyer_id === profile.id && o.status === "countered" && Number(o.counter_amount) > 0 && Date.parse(o.expires_at) > Date.now());
          return c ? (
            <div id="my-listing-offer" data-testid="listing-counter-notice" className="mt-3">
              <NegotiationCard offerId={c.id} viewer="buyer" status="countered" listedCents={listedCentsOf(listing)} offeredCents={Math.round(Number(c.amount) * 100)} counterCents={Math.round(Number(c.counter_amount) * 100)}
                deadline={c.expires_at} version={`${c.status}-${c.amount}-${c.counter_amount}`} onExpire={() => void load()}
                actions={() => <Button asChild size="sm" className="w-full"><Link to="/offers" hash={`my-offer-${c.id}`}>Accept, counteroffer or decline</Link></Button>} />
            </div>
          ) : null;
        })()}
        {isSeller && offers.length > 0 && (
          <div className="mt-4">
            <h2 className="mb-2 text-sm font-bold">Offers</h2>
            <div className="space-y-2">
              {offers.map((o) => (
                <div key={o.id} id={`offer-${o.id}`} data-testid="listing-offer-row" className="flex flex-wrap items-center justify-between gap-2 pb-panel p-3 text-sm">
                  <div>
                    <p className="font-semibold">@{o.buyer_username} — ${Number(o.amount).toFixed(2)}</p>
                    <p className="text-[10px] capitalize text-muted-foreground">{o.status === "countered" && Number(o.counter_amount) > 0 ? `You countered at $${Number(o.counter_amount).toFixed(2)} — waiting for the buyer` : o.status}</p>
                  </div>
                  {o.status === "pending" && !closed && (
                    <div className="flex gap-1">
                      <button onClick={() => respondOffer(o, "accepted")} className="rounded-lg bg-primary px-3 py-1 text-xs font-bold text-primary-foreground">Accept</button>
                      <button onClick={() => { setCounterText(""); setCounterHours(24); setCounterFor(counterFor === o.id ? null : o.id); }} className="rounded-lg border border-border px-3 py-1 text-xs font-bold">Counteroffer</button>
                      <button onClick={() => respondOffer(o, "rejected")} className="rounded-lg bg-muted px-3 py-1 text-xs">Reject</button>
                    </div>
                  )}
                  {(o.status === "pending" || o.status === "countered") && !closed && Date.parse(o.expires_at) > Date.now() && (
                    <div className="w-full basis-full">
                      <NegotiationCard offerId={o.id} viewer="seller" status={o.status} listedCents={listedCentsOf(listing)} offeredCents={Math.round(Number(o.amount) * 100)} counterCents={o.counter_amount == null ? null : Math.round(Number(o.counter_amount) * 100)}
                        deadline={o.expires_at} version={`${o.status}-${o.amount}-${o.counter_amount ?? 0}`} onExpire={() => void load()} />
                    </div>
                  )}
                  {o.status === "pending" && !closed && counterFor === o.id && (() => {
                    const check = counterCheck(Math.round(Number(o.amount) * 100), counterText);
                    return (
                      <form className="mt-2 flex w-full basis-full flex-wrap items-center gap-2" data-testid="listing-counter-form" onSubmit={(e) => { e.preventDefault(); if (check.ok) void sendCounter(o.id, check.cents); }}>
                        <label className="sr-only" htmlFor={`counter-${o.id}`}>Your price (USD)</label>
                        <input id={`counter-${o.id}`} inputMode="decimal" autoComplete="off" placeholder="Your price, e.g. 45.00" value={counterText} onChange={(e) => setCounterText(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg bg-input px-3 text-sm outline-hidden" />
                        <div className="basis-full"><OfferDurationPicker value={counterHours} onChange={setCounterHours} disabled={counterBusy} /></div>
                        <button type="submit" disabled={!check.ok || counterBusy} className="h-9 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50">{counterBusy ? "Sending…" : "Send counteroffer"}</button>
                        <p className={`basis-full text-[11px] ${counterText && !check.ok ? "text-destructive" : "text-muted-foreground"}`}>{counterText && !check.ok ? check.message : "Must be higher than the buyer's offer. Choose how long this counteroffer stays open; every counteroffer starts a fresh window."}</p>
                      </form>
                    );
                  })()}
                </div>
              ))}
            </div>
          </div>
        )}

        {type === "auction" && bids.length > 0 && (
          <div className="mt-4">
            <h2 className="mb-2 text-sm font-bold">Bid History</h2>
            <div className="space-y-1 pb-panel p-3">
              {bids.map((b) => (
                <div key={b.id} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">@{b.username}</span>
                  <span className="font-semibold">${Number(b.amount).toFixed(0)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <MoreFromSeller
          sellerId={listing.seller_id}
          category={(listing as any).category}
          excludeId={listing.id}
        />
        <RecommendedListings department={(listing as any).department} excludeId={listing.id} />
      </div>
    </div>
    </AppShell>
  );
}
