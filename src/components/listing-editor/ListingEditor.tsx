import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ArrowLeft, Camera, Check, Gavel, HandCoins, ImageIcon, Lock, MapPin, Package, Repeat, Settings2, ShoppingCart, Sparkles, Tag, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ListingPhotoManager } from "@/components/ListingPhotoManager";
import { MarketplaceProductDetails } from "@/components/MarketplaceProductDetails";
import { ProductAIIdentify } from "@/components/ProductAIIdentify";
import { CertificateVerification } from "@/components/CertificateVerification";
import { ShippingEstimator } from "@/components/ShippingEstimator";
import { useComposerDraft } from "@/hooks/useComposerDraft";
import { listingDraftFields } from "@/lib/composerDrafts";
import { estimatePackage } from "@/lib/packageEstimate.functions";
import { screenListingFn } from "@/lib/trustSafety.functions";
import { PickupPlaceForm } from "@/components/pickup/PickupPlaceForm";
import { getListingPickupFn, getPickupPlacesFn, setListingPickupFn } from "@/lib/pickupSelling.functions";
import { classifyShipItem, quoteShipping, NONMACHINABLE_SURCHARGE_CENTS, type CardShipOption } from "@/lib/shippingRules";
import { isBulkLot, lotFields, MAX_STOCK } from "@/lib/bulkLots";
import { validateListingImage } from "@/lib/listingDisplay";
import { confirmOffPlatform } from "@/lib/offPlatformGuard";
import { AVAILABILITY_LABEL } from "@/lib/listingAvailability";
import {
  EDITOR_SECTIONS, FULFILLMENT_LABEL, LISTING_DURATIONS, emptyListingForm, formFromListing, isFormEmpty, listingInsertRow, listingLocks,
  listingUpdateRow, validateListingForm, type CardCondition, type EditorSection, type Fulfillment, type ListingForm, type ListingRow, type ShipMode, type ShipPreset,
} from "@/lib/listingEditor";
import { vehicleLockMessage } from "@/lib/vehicleLock";
import { useVehicleSales } from "@/hooks/useVehicleSales";

const CardScanner = lazy(() => import("@/components/CardScanner").then((m) => ({ default: m.CardScanner })));
const NO_FILES: never[] = [];
type ConditionPrices = Partial<Record<CardCondition, number>>;
const COND_FACTOR: Record<CardCondition, number> = { NM: 1, LP: 0.85, MP: 0.7, Damaged: 0.5 };
const priceFor = (c: CardCondition, base: number, cp: ConditionPrices | null) => Number((cp?.[c] ?? base * COND_FACTOR[c]).toFixed(2));
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const FIELD = "mt-1 w-full rounded-lg bg-input px-3 py-2.5 text-sm text-foreground ring-1 ring-border/60 outline-hidden focus-visible:ring-2 focus-visible:ring-gold/60 disabled:opacity-60";
const LABEL = "block text-xs font-semibold text-muted-foreground";
const SECTION_ICON: Record<EditorSection, typeof Tag> = { details: Tag, photos: ImageIcon, pricing: HandCoins, delivery: Truck, specifics: Sparkles, settings: Settings2 };

function Section({ id, title, hint, done, children }: { id: EditorSection; title: string; hint?: string; done: boolean; children: ReactNode }) {
  const Icon = SECTION_ICON[id];
  return (
    <section id={`listing-${id}`} aria-labelledby={`listing-${id}-title`} className="pb-panel scroll-mt-28 p-4 sm:p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gold/10 text-gold ring-1 ring-gold/30"><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id={`listing-${id}-title`} className="text-base font-bold sm:text-lg">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {done && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-money-in/15 px-2 py-0.5 text-[11px] font-bold text-money-in"><Check className="h-3 w-3" aria-hidden="true" />Ready</span>}
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function MethodCard({ icon: Icon, label, hint, on, disabled, onToggle, children }: { icon: typeof Tag; label: string; hint: string; on: boolean; disabled?: boolean; onToggle: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className={`rounded-xl p-3 ring-1 transition ${on ? "bg-gold/5 ring-gold/60" : "bg-card ring-border/60"}`}>
      <label className={`flex items-start gap-3 ${disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${on ? "text-gold" : "text-muted-foreground"}`} aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
        <input type="checkbox" aria-label={label} className="mt-1 size-5 shrink-0 accent-[var(--gold)]" checked={on} disabled={disabled} onChange={(e) => onToggle(e.target.checked)} />
      </label>
      {on && children && <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>}
    </div>
  );
}

type Place = { id: string; label: string | null; areaLabel: string; city: string; state: string };

/**
 * One editor for creating and editing a Marketplace listing: six sections, section navigation, a Save bar that is
 * always on screen, a full-screen layout on phones. Every rule (photos, stock, bids, shipping) lives in
 * src/lib/listingEditor.ts and is enforced again by the database.
 */
export function ListingEditor({ mode, listing, userId, isSeller, onSaved }: { mode: "create" | "edit"; listing?: ListingRow; userId: string; isSeller: boolean; onSaved?: () => void }) {
  const nav = useNavigate();
  const vehiclesOpen = useVehicleSales();
  const screenListing = useServerFn(screenListingFn), estimatePkg = useServerFn(estimatePackage);
  const readPlaces = useServerFn(getPickupPlacesFn), readPickup = useServerFn(getListingPickupFn), savePickup = useServerFn(setListingPickupFn);
  const initial = useMemo(() => (listing ? formFromListing(listing) : emptyListingForm()), [listing?.id]);
  const [f, setF] = useState<ListingForm>(initial);
  const [dirty, setDirty] = useState(false);
  const set = (patch: Partial<ListingForm>) => { setF((prev) => ({ ...prev, ...patch })); setDirty(true); };
  const locks = useMemo(() => (listing ? listingLocks(listing) : undefined), [listing]);
  const priceLocked = !!locks?.hasBids, closed = !!locks?.closed;
  const isDraftRow = mode === "edit" && listing?.visibility === "draft";

  const [busy, setBusy] = useState<null | "publish" | "draft" | "save">(null);
  const saving = useRef(false);
  const [problem, setProblem] = useState<{ section: EditorSection; message: string } | null>(null);
  const [active, setActive] = useState<EditorSection>("details");
  const [condPrices, setCondPrices] = useState<ConditionPrices | null>(null);
  const [identifying, setIdentifying] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [pkgSource, setPkgSource] = useState<"ai" | "typical" | null>(null);
  const [carrierCents, setCarrierCents] = useState<number | null>(null);
  const [tradeCards, setTradeCards] = useState<{ id: string; name: string }[]>([]);
  const [tradeError, setTradeError] = useState(false);
  const [pickup, setPickup] = useState<{ open: boolean; places: Place[] } | null>(null);
  const [pickupTouched, setPickupTouched] = useState(false);
  const [addingPlace, setAddingPlace] = useState(false);
  const [pickupError, setPickupError] = useState<string | null>(null);
  const pickupErrorRef = useRef<string | null>(null);

  // Local Pickup: the seller's own saved places (private) and, when editing, how this listing is received today.
  useEffect(() => {
    let live = true;
    void readPlaces().then((r) => { if (live) setPickup({ open: r.installed, places: r.places.map((p) => ({ id: p.id, label: p.label, areaLabel: p.areaLabel, city: p.city, state: p.state })) }); })
      .catch(() => { if (live) setPickup({ open: false, places: [] }); });
    if (listing) void readPickup({ data: { listingIds: [listing.id] } }).then((m) => { const cur = m[listing.id]; if (live && cur) setF((prev) => ({ ...prev, fulfillment: cur.mode })); }).catch(() => undefined);
    return () => { live = false; };
  }, [listing?.id, readPlaces, readPickup]);
  // A place added from inside the listing is saved to the seller's settings, then selected here without touching the rest of the form.
  const placeAdded = async (id: string) => {
    const r = await readPlaces().catch(() => null);
    if (r) setPickup({ open: r.installed, places: r.places.map((p) => ({ id: p.id, label: p.label, areaLabel: p.areaLabel, city: p.city, state: p.state })) });
    set({ pickupPlaceId: id }); setPickupTouched(true); setAddingPlace(false);
  };
  useEffect(() => { if (pickup?.places.length && !f.pickupPlaceId) setF((prev) => ({ ...prev, pickupPlaceId: pickup.places[0]!.id })); }, [pickup, f.pickupPlaceId]);

  // Create only: the unfinished listing is kept on this device and brought back when the seller returns.
  const draftFields = { title: f.title, desc: f.desc, tcgNumber: f.tcgNumber, tcgSet: f.tcgSet, tcgYear: f.tcgYear, condition: f.condition, buyNowPrice: f.buyNowPrice, auctionStart: f.auctionStart, auctionDays: f.auctionDays, shippingPrice: f.shippingPrice, shippingPreset: f.shippingPreset, weightOz: f.weightOz, shipMode: f.shipMode, cardShip: f.cardShip, category: f.category, department: f.department, stock: f.stock, enableBuyNow: f.buyNow, enableAuction: f.auction, enableOffers: f.offers, enableTrades: f.trades, envelopeStiff: f.envelopeStiff, dims: f.dims, photos: f.photos, productDetails: f.productDetails };
  const deviceDraft = useComposerDraft("listing", mode === "create" ? userId : null, { fields: draftFields, files: NO_FILES, empty: isFormEmpty(f) }, (draft) => {
    const d = listingDraftFields(draft.fields), t = d.text;
    setF((prev) => ({
      ...prev, title: t.title ?? prev.title, desc: t.desc ?? prev.desc, tcgNumber: t.tcgNumber ?? prev.tcgNumber, tcgSet: t.tcgSet ?? prev.tcgSet, tcgYear: t.tcgYear ?? prev.tcgYear,
      condition: (["NM", "LP", "MP", "Damaged"].includes(t.condition ?? "") ? t.condition : prev.condition) as CardCondition,
      buyNowPrice: t.buyNowPrice ?? prev.buyNowPrice, auctionStart: t.auctionStart ?? prev.auctionStart, auctionDays: t.auctionDays ?? prev.auctionDays, shippingPrice: t.shippingPrice ?? prev.shippingPrice,
      shippingPreset: (["stamp", "pwe", "bubble", "small_box"].includes(t.shippingPreset ?? "") ? t.shippingPreset : prev.shippingPreset) as ShipPreset,
      weightOz: t.weightOz ?? prev.weightOz, shipMode: (["recommended", "carrier", "free", "flat"].includes(t.shipMode ?? "") ? t.shipMode : prev.shipMode) as ShipMode,
      cardShip: (["standard", "tracked", "free"].includes(t.cardShip ?? "") ? t.cardShip : prev.cardShip) as CardShipOption,
      category: t.category ?? prev.category, department: t.department ?? prev.department, stock: t.stock ?? prev.stock,
      buyNow: d.flags.enableBuyNow ?? prev.buyNow, auction: d.flags.enableAuction ?? prev.auction, offers: d.flags.enableOffers ?? prev.offers, trades: d.flags.enableTrades ?? prev.trades, envelopeStiff: d.flags.envelopeStiff === true ? true : prev.envelopeStiff,
      dims: d.dims ?? prev.dims, photos: d.photos.filter((u) => !validateListingImage(u)), productDetails: (d.productDetails as ListingForm["productDetails"]) ?? prev.productDetails,
    }));
  });

  // Create only: details handed over by the scanner in the Vault ("List for Sale" / "Start Auction").
  useEffect(() => {
    if (mode !== "create") return;
    try {
      const raw = sessionStorage.getItem("pbl_prefill_listing");
      if (!raw) return;
      sessionStorage.removeItem("pbl_prefill_listing");
      const d = JSON.parse(raw);
      const base = Number(d.estimated_value) || Number(d.condition_prices?.NM) || 0;
      if (d.condition_prices) setCondPrices(d.condition_prices);
      set({
        buyNow: d?.listing_type !== "auction" && d?.listing_type !== "offer", auction: d?.listing_type === "auction", offers: d?.listing_type === "offer",
        ...(d.image && !validateListingImage(d.image) ? { photos: [d.image] } : {}), ...(d.name ? { title: String(d.name) } : {}),
        ...(d.tcg_number ? { tcgNumber: String(d.tcg_number) } : {}), ...(d.set ? { tcgSet: String(d.set) } : {}), ...(d.year ? { tcgYear: String(d.year) } : {}),
        ...(base && d?.listing_type === "auction" ? { auctionStart: String(base) } : base && d?.listing_type !== "offer" ? { buyNowPrice: String(base) } : {}),
      });
      toast.success(`Filled from scan: ${d.name || "card"}`);
    } catch { /* nothing to pre-fill */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setTradeCards([]); setTradeError(false);
    if (mode !== "create" || !f.trades) return;
    let live = true;
    void supabase.from("vault_cards").select("id,name").eq("user_id", userId).eq("status", "available").eq("is_sold", false).eq("collection_only", false)
      .eq("visibility", "public").or("accept_trades.eq.true,trade_plus_cash.eq.true").order("name").limit(500)
      .then(({ data, error }) => { if (live) { setTradeError(!!error); setTradeCards(data ?? []); } });
    return () => { live = false; };
  }, [userId, f.trades, mode]);

  // Leaving with unsaved changes asks first (edit mode; a new listing is kept as a device draft instead).
  useBlocker({ shouldBlockFn: () => mode === "edit" && dirty && !saving.current && !window.confirm("You have unsaved changes. Leave without saving?"), enableBeforeUnload: () => mode === "edit" && dirty });

  const shipKind = classifyShipItem({ category: f.category, department: f.department, title: f.title, gradingCompany: f.department === "collectibles" && f.certificate.cert.trim() ? f.certificate.grader : null, bulkLot: isBulkLot(f.productDetails) });
  const isCard = shipKind === "single_card";
  const cards = f.department === "collectibles";
  const multiStock = Number(f.stock) > 1;

  function applyId(d: any) {
    if (!d) return;
    const cp: ConditionPrices | null = d.condition_prices || null;
    setCondPrices(cp);
    const base = Number(d.estimated_value) || Number(cp?.NM) || 0;
    const parts = [d.category, d.set, d.year && `(${d.year})`, d.tcg_number && `#${d.tcg_number}`].filter(Boolean);
    setF((prev) => ({
      ...prev, ...(d.name ? { title: String(d.name) } : {}), tcgNumber: prev.tcgNumber || String(d.tcg_number ?? ""), tcgSet: prev.tcgSet || String(d.set ?? ""), tcgYear: prev.tcgYear || String(d.year ?? ""),
      desc: prev.desc.trim() || parts.join(" • "), ...(base && !priceLocked ? { buyNowPrice: String(priceFor((prev.condition || "NM") as CardCondition, base, cp)) } : {}),
    }));
    setDirty(true);
  }
  async function aiIdentify() {
    const q = f.title.trim() || f.desc.trim() || f.tcgNumber.trim();
    if (!q) return toast.error("Type a card name, number, or description first");
    setIdentifying(true);
    try {
      const { data, error } = await supabase.functions.invoke("identify-card", { body: { query: [q, f.tcgNumber && `#${f.tcgNumber}`, f.tcgSet && `set: ${f.tcgSet}`, f.tcgYear && `year: ${f.tcgYear}`].filter(Boolean).join(" ") } });
      if (error) throw error;
      applyId(data);
      toast.success(`Identified: ${data?.name || q}${data?.set ? ` • ${data.set}` : ""}`);
    } catch (e: any) { toast.error(e?.message || "Identify failed"); } finally { setIdentifying(false); }
  }
  function setCondition(c: CardCondition) {
    const base = Number(condPrices?.NM) || 0;
    set({ condition: c, ...(cards && base && !priceLocked ? { buyNowPrice: String(priceFor(c, base, condPrices)) } : {}) });
  }
  const goTo = (id: EditorSection) => { setActive(id); document.getElementById(`listing-${id}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); };

  const context = { mode, ...(locks ? { locks } : {}), tradeCardIds: tradeCards.map((c) => c.id), pickupOpen: !!pickup?.open, pickupPlaceIds: pickup?.places.map((p) => p.id) ?? [], vehiclesOpen };
  const done: Record<EditorSection, boolean> = {
    details: !!f.title.trim() && !!f.desc.trim() && (cards ? !!f.condition : !!f.productDetails["condition"]),
    photos: f.photos.length >= 2,
    pricing: (f.buyNow && Number(f.buyNowPrice) > 0) || (f.auction && Number(f.auctionStart) > 0) || (!f.buyNow && !f.auction && (f.offers || f.trades)),
    delivery: f.fulfillment === "shipping" || (!!pickup?.open && !!f.pickupPlaceId),
    specifics: true, settings: true,
  };

  async function applyPickup(listingId: string): Promise<boolean> {
    if (!pickup?.open || (mode === "edit" && !pickupTouched)) return true;
    if (mode === "create" && f.fulfillment === "shipping") return true;
    const r = await savePickup({ data: { listingId, mode: f.fulfillment, placeId: f.fulfillment === "shipping" ? null : f.pickupPlaceId } }).catch(() => ({ ok: false as const, unavailable: false, error: "The connection dropped." }));
    pickupErrorRef.current = r.ok ? null : r.error; setPickupError(pickupErrorRef.current);
    return !!r.ok;
  }

  async function submit(kind: "publish" | "draft" | "save") {
    if (saving.current) return; // one save at a time, however often the button is pressed
    const found = validateListingForm(f, { ...context, draft: kind === "draft" || (kind === "save" && isDraftRow) });
    setProblem(found);
    if (found) { toast.error(found.message); goTo(found.section); return; }
    if (kind !== "draft" && !confirmOffPlatform(f.title, f.desc)) return;
    saving.current = true; setBusy(kind);
    try {
      if (mode === "create") {
        if (!isSeller) await supabase.from("profiles").update({ is_seller: true }).eq("id", userId);
        const { data: created, error } = await supabase.from("listings").insert(listingInsertRow(f, userId, isCard) as never).select("id").single();
        if (error || !created) { toast.error(vehicleLockMessage(error) ?? (/image/i.test(error?.message ?? "") ? "Photo upload didn't save. Please re-upload your photos and try again." : error?.message ?? "The listing could not be saved.")); return; }
        await deviceDraft.clear();
        const pickupOk = await applyPickup(created.id);
        if (kind === "draft") toast.success("Draft saved. Publish it from My Listings when you're ready.");
        else if (!pickupOk) toast.error(`Saved as a draft: the pickup choice could not be saved${pickupErrorRef.current ? ` (${pickupErrorRef.current})` : ""}. Open the draft, check Delivery and publish again.`);
        else {
          const screen = await screenListing({ data: { listingId: created.id } }).catch(() => null);
          if (screen?.outcome === "in_review") toast.message("Listing submitted — it's getting a quick safety review before it goes live.");
          else if (screen?.outcome === "published") toast.success("Listing published");
          else toast.message("Saved as a draft: the safety review didn't finish. Publish it from My Listings.");
        }
        setDirty(false);
        void nav({ to: "/my-listings" });
        return;
      }
      if (!listing || !locks) return;
      const { error } = await supabase.from("listings").update(listingUpdateRow(f, listing, isCard, locks) as never).eq("id", listing.id);
      if (error) { toast.error(vehicleLockMessage(error) ?? error.message); return; }
      const pickupOk = await applyPickup(listing.id);
      if (!pickupOk) toast.error(`Your changes were saved, but the pickup choice could not be${pickupErrorRef.current ? ` (${pickupErrorRef.current})` : ""}. Check Delivery and save again.`);
      if (kind === "publish" && pickupOk) {
        const screen = await screenListing({ data: { listingId: listing.id } }).catch((e: unknown) => (e instanceof Error && /already_screened/.test(e.message) ? "waiting" as const : null));
        if (screen === "waiting") toast.message("This listing is already with the safety review team.");
        else if (screen?.outcome === "in_review") toast.message("Listing submitted — it's getting a quick safety review before it goes live.");
        else if (screen?.outcome === "published") toast.success("Listing published");
        else toast.error("Saved, but it could not be published right now. Try again from My Listings.");
      } else if (pickupOk) toast.success("Changes saved");
      setDirty(false); setPickupTouched(false);
      onSaved?.();
    } finally { saving.current = false; setBusy(null); }
  }

  const cancel = () => { void nav({ to: "/my-listings" }); };
  const heading = mode === "create" ? "Create listing" : "Edit listing";
  const statusNote = mode === "create"
    ? (isFormEmpty(f) ? "Nothing typed yet" : deviceDraft.state === "failed" ? "This draft could not be saved on this device" : deviceDraft.state === "saved" ? (deviceDraft.restored ? "Draft restored from this device" : "Draft saved on this device") : "Saving draft…")
    : dirty ? "Unsaved changes" : "All changes saved";

  return (
    <div data-testid="listing-editor" className="fixed inset-0 z-40 flex flex-col bg-background lg:static lg:z-auto lg:block">
      {/* Top bar: always shows where you are and how to leave */}
      <header className="flex shrink-0 items-center gap-3 border-b border-gold/25 bg-background/95 px-3 py-3 backdrop-blur lg:mx-auto lg:max-w-6xl lg:rounded-t-2xl lg:border-x lg:border-t lg:px-6">
        <button type="button" onClick={cancel} aria-label="Back to My Listings" className="flex size-10 shrink-0 items-center justify-center rounded-full ring-1 ring-border hover:ring-gold/60"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-black sm:text-xl">{heading}</h1>
          <p role="status" data-testid="listing-editor-status" className="truncate text-xs text-muted-foreground">{f.title.trim() ? `${f.title.trim()} · ` : ""}{statusNote}</p>
        </div>
        {locks && <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${locks.state === "available" ? "bg-money-in/15 text-money-in" : "bg-muted text-muted-foreground"}`}>{isDraftRow ? "Draft" : listing?.visibility === "private" ? "Paused" : AVAILABILITY_LABEL[locks.state]}</span>}
        {mode === "create" && !isFormEmpty(f) && <button type="button" onClick={() => { setF(emptyListingForm()); void deviceDraft.clear(); }} className="hidden shrink-0 text-xs font-semibold text-muted-foreground underline underline-offset-2 sm:block">Discard draft</button>}
      </header>

      {/* Section navigation on phones */}
      <nav aria-label="Listing sections" className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border/60 bg-background px-3 py-2 lg:hidden">
        {EDITOR_SECTIONS.map((s) => (
          <button key={s.id} type="button" onClick={() => goTo(s.id)} aria-current={active === s.id ? "step" : undefined}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ring-1 ${active === s.id ? "bg-gold text-gold-foreground ring-gold" : "bg-card ring-border"}`}>
            {done[s.id] && <Check className="h-3 w-3" aria-hidden="true" />}{s.label}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-visible">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-3 py-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:border-x lg:border-gold/25 lg:px-6 lg:py-6">
          {/* Section navigation on desktop */}
          <aside className="hidden lg:block">
            <nav aria-label="Listing sections" className="sticky top-4 space-y-1">
              {EDITOR_SECTIONS.map((s, i) => {
                const Icon = SECTION_ICON[s.id];
                return (
                  <button key={s.id} type="button" onClick={() => goTo(s.id)} aria-current={active === s.id ? "step" : undefined}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${active === s.id ? "bg-gold/10 text-gold ring-1 ring-gold/50" : "text-muted-foreground hover:bg-card hover:text-foreground"}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{i + 1}. {s.label}</span>
                    {done[s.id] ? <Check className="h-4 w-4 shrink-0 text-money-in" aria-label="Ready" /> : problem?.section === s.id ? <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-label="Needs attention" /> : null}
                  </button>
                );
              })}
              <p className="px-3 pt-3 text-[11px] leading-relaxed text-muted-foreground">Whichever completes first — a purchase, accepted offer, winning bid or accepted trade — closes the listing for everyone else.</p>
            </nav>
          </aside>

          <div className="min-w-0 space-y-4">
            {closed && <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />This listing is {AVAILABILITY_LABEL[locks!.state].toLowerCase()}, so it can't be changed. Its sale, offer and order records stay as they are.</p>}
            {priceLocked && !closed && <p role="status" className="flex items-start gap-2 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />Bidding has started. The price, selling methods, auction end and reserve are locked until the auction finishes. You can still improve the description, photos and details.</p>}

            <fieldset disabled={closed || !!busy} className="min-w-0 space-y-4">
              <Section id="details" title="Item Details" hint="What you're selling, in the words buyers search for." done={done.details}>
                <div>
                  <label className={LABEL} htmlFor="listing-title">Title</label>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <input id="listing-title" maxLength={160} className={`${FIELD} mt-0 min-w-0 flex-1 basis-60`} placeholder="e.g. Dragonite Fossil 4/62 Holo" value={f.title} onChange={(e) => set({ title: e.target.value })} />
                    {cards && <>
                      <Button type="button" variant="outline" onClick={() => setScanning(true)}><Camera className="h-4 w-4" />Scan card</Button>
                      <Button type="button" variant="outline" disabled={identifying} onClick={() => void aiIdentify()}><Sparkles className="h-4 w-4" />{identifying ? "Identifying…" : "AI identify"}</Button>
                    </>}
                  </div>
                  {cards && <p className="mt-1 text-[11px] text-muted-foreground">Scan identifies a card from its photo, or type a name and use AI identify. The price follows the condition you pick.</p>}
                </div>
                <label className={LABEL}>Description
                  <textarea rows={5} maxLength={5000} className={`${FIELD} resize-y`} placeholder="Condition notes, what's included, anything a buyer should know." value={f.desc} onChange={(e) => set({ desc: e.target.value })} />
                </label>
                <div className="grid gap-4 md:grid-cols-2">
                  <MarketplaceProductDetails part="classification" department={f.department} category={f.category} details={f.productDetails} onChange={(department, category, productDetails) => set({ department, category, productDetails })} />
                  <div className="space-y-4">
                    {cards && <div>
                      <p className={LABEL}>Condition <span className="text-destructive">*</span></p>
                      <div className="mt-1 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Card condition">
                        {(["NM", "LP", "MP", "Damaged"] as const).map((c) => (
                          <button key={c} type="button" role="radio" aria-checked={f.condition === c} onClick={() => setCondition(c)}
                            className={`rounded-lg py-2.5 text-xs font-bold ring-1 transition ${f.condition === c ? "bg-gold text-gold-foreground ring-gold" : "bg-card text-muted-foreground ring-border/60 hover:ring-gold/50"}`}>{c === "Damaged" ? "DMG" : c}</button>
                        ))}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">Near Mint · Lightly Played · Moderately Played · Damaged</p>
                    </div>}
                    <label className={LABEL}>Quantity
                      <input type="number" min={Math.max(1, locks?.sold ?? 1)} max={MAX_STOCK} step="1" inputMode="numeric" aria-label="Number in stock" disabled={priceLocked} className={FIELD} value={f.stock} onChange={(e) => set({ stock: e.target.value })} />
                      <span className="mt-1 block text-[11px] font-normal">{isBulkLot(f.productDetails) ? "Number of identical lots. The price is for one lot." : "Identical items only. The price is for one."} More than one works with Buy Now only.{locks?.sold ? ` ${locks.sold} already sold.` : ""}</span>
                    </label>
                  </div>
                </div>
                {mode === "create" && <p className="text-xs text-muted-foreground">Listing many different items? <Link to="/sell/bulk" className="font-semibold text-gold underline">List them all at once</Link></p>}
              </Section>

              <Section id="photos" title="Photos" hint="2 to 10 real photos. The first is the main photo; drag or use the arrows to reorder." done={done.photos}>
                <ListingPhotoManager value={f.photos} onChange={(photos) => set({ photos })} label={cards ? "Photos (front, back and extras)" : "Product photos"} />
                <ProductAIIdentify department={f.department} images={f.photos.slice(0, 2)} hint={f.title} details={f.productDetails} onApply={(p) => set({ ...(p.title ? { title: p.title } : {}), ...(p.description ? { desc: p.description } : {}), productDetails: { ...p.details, ...lotFields(f.productDetails) } })} />
              </Section>

              <Section id="pricing" title="Pricing & Selling Methods" hint="Turn on any combination. The first one to complete closes the listing for everyone else." done={done.pricing}>
                <fieldset disabled={priceLocked} className="space-y-3">
                  <MethodCard icon={ShoppingCart} label="Buy Now" hint="A fixed price buyers can pay straight away." on={f.buyNow} onToggle={(v) => set({ buyNow: v })}>
                    <label className={LABEL}>Buy Now price ($)
                      <input type="number" min="0.01" step="0.01" inputMode="decimal" aria-label="Buy Now price" className={FIELD} value={f.buyNowPrice} onChange={(e) => set({ buyNowPrice: e.target.value })} />
                    </label>
                  </MethodCard>
                  <MethodCard icon={HandCoins} label="Make Offer" hint="Buyers send an offer; you accept, decline or counter." on={f.offers} disabled={multiStock} onToggle={(v) => set({ offers: v })} />
                  <MethodCard icon={Gavel} label="Auction / Bid" hint="Buyers bid until the end time. The first bid locks Buy Now and offers." on={f.auction} disabled={multiStock} onToggle={(v) => set({ auction: v, ...(v && mode === "edit" && !f.auctionEndsAt ? { auctionEndsAt: new Date(Date.now() + 3 * 86_400_000).toISOString() } : {}) })}>
                    <label className={LABEL}>Starting bid ($)
                      <input type="number" min="0.01" step="0.01" inputMode="decimal" aria-label="Starting bid" className={FIELD} value={f.auctionStart} onChange={(e) => set({ auctionStart: e.target.value })} />
                    </label>
                    {mode === "create" ? (
                      <label className={LABEL}>Auction length
                        <select aria-label="Auction length" className={FIELD} value={f.auctionDays} onChange={(e) => set({ auctionDays: e.target.value })}>{["1", "3", "5", "7"].map((d) => <option key={d} value={d}>{d} day{d === "1" ? "" : "s"}</option>)}</select>
                      </label>
                    ) : (
                      <label className={LABEL}>Auction ends
                        <input type="datetime-local" aria-label="Auction ends" className={FIELD}
                          value={f.auctionEndsAt && !Number.isNaN(Date.parse(f.auctionEndsAt)) ? new Date(Date.parse(f.auctionEndsAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
                          onChange={(e) => set({ auctionEndsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
                      </label>
                    )}
                    <label className={LABEL}>Reserve price ($, optional)
                      <input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Reserve price" className={FIELD} value={f.reservePrice} onChange={(e) => set({ reservePrice: e.target.value })} />
                    </label>
                  </MethodCard>
                  {mode === "create" ? (
                    <MethodCard icon={Repeat} label="Trade" hint="Members can propose a trade through PB Trade." on={f.trades} disabled={multiStock} onToggle={(v) => set({ trades: v })}>
                      <label className={`${LABEL} sm:col-span-2`}>Vault item for this listing
                        <select aria-label="Vault item for this listing" className={FIELD} value={f.tradeCardId} onChange={(e) => set({ tradeCardId: e.target.value })}>
                          <option value="">Choose an item</option>{tradeCards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        {tradeError ? <span role="alert" className="mt-1 block text-destructive">Vault items could not be loaded. Turn Trade off and on to retry.</span> : tradeCards.length === 0 && <span className="mt-1 block font-normal">No public trade-enabled items. <Link to="/vault" className="text-gold underline">Manage your Vault</Link></span>}
                      </label>
                    </MethodCard>
                  ) : f.trades && <p className="rounded-xl bg-card p-3 text-xs text-muted-foreground ring-1 ring-border/60"><Repeat className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Open to trades through PB Trade. Trade settings are managed from your Vault.</p>}
                  {multiStock && <p className="text-xs text-muted-foreground">With more than one in stock, only Buy Now is available.</p>}
                </fieldset>
              </Section>

              <Section id="delivery" title="Delivery & Fulfillment" hint="How the buyer receives the item." done={done.delivery}>
                <div role="radiogroup" aria-label="How buyers receive this item" className="grid gap-2 sm:grid-cols-3">
                  {(["shipping", "pickup", "both"] as Fulfillment[]).map((m) => {
                    const unavailable = m !== "shipping" && !pickup?.open;
                    const Icon = m === "shipping" ? Truck : m === "pickup" ? MapPin : Package;
                    return (
                      <button key={m} type="button" role="radio" aria-checked={f.fulfillment === m} disabled={unavailable} data-fulfillment={m}
                        onClick={() => { set({ fulfillment: m }); setPickupTouched(true); }}
                        className={`flex min-h-20 flex-col items-start gap-1 rounded-xl p-3 text-left ring-1 transition disabled:cursor-not-allowed disabled:opacity-55 ${f.fulfillment === m ? "bg-gold/10 ring-gold" : "bg-card ring-border/60 hover:ring-gold/50"}`}>
                        <Icon className={`h-5 w-5 ${f.fulfillment === m ? "text-gold" : "text-muted-foreground"}`} aria-hidden="true" />
                        <span className="text-sm font-bold">{FULFILLMENT_LABEL[m]}</span>
                        <span className="text-[11px] text-muted-foreground">{m === "shipping" ? "Sent to the buyer with a label." : unavailable ? "Not open yet" : m === "pickup" ? "Collected in person at a verified handoff." : "The buyer chooses at checkout."}</span>
                      </button>
                    );
                  })}
                </div>
                {pickup && !pickup.open && <p data-testid="pickup-not-open" className="rounded-xl bg-card p-3 text-xs text-muted-foreground ring-1 ring-border/60"><MapPin className="mr-1 inline h-3.5 w-3.5 text-gold" aria-hidden="true" />Local Pickup isn't open yet, so this listing ships for now. Once it opens you can add pickup here without re-listing; nothing is switched on for your existing listings automatically.</p>}
                {pickup?.open && f.fulfillment !== "shipping" && (
                  <div className="rounded-xl bg-card p-3 ring-1 ring-border/60">
                    {pickup.places.length ? (
                      <label className={LABEL}>Pickup place
                        <select aria-label="Pickup place" className={FIELD} value={f.pickupPlaceId} onChange={(e) => { set({ pickupPlaceId: e.target.value }); setPickupTouched(true); }}>
                          {pickup.places.map((p) => <option key={p.id} value={p.id}>{p.label || p.areaLabel} — shown to shoppers as "{p.areaLabel}"</option>)}
                        </select>
                      </label>
                    ) : <p className="text-xs font-semibold">No pickup addresses saved</p>}
                    {addingPlace ? <div className="mt-2"><PickupPlaceForm compact onSaved={(id) => void placeAdded(id)} onCancel={() => setAddingPlace(false)} /></div>
                      : <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setAddingPlace(true)}><MapPin className="h-3.5 w-3.5" />{pickup.places.length ? "Add new address" : "Add pickup address"}</Button>}
                    {pickupError && <p role="alert" className="mt-2 text-xs font-semibold text-destructive">Pickup couldn't be saved: {pickupError}</p>}
                    <p className="mt-2 text-[11px] text-muted-foreground">Shoppers only see the approximate city and state. The exact address stays private until a confirmed appointment and the identity checks. <Link to="/pickup" className="font-semibold text-gold underline">Manage pickup places</Link></p>
                  </div>
                )}

                {f.fulfillment === "pickup" ? <p className="text-xs text-muted-foreground">No shipping is charged: the buyer collects the item in person.</p> : (
                  <div className="space-y-3 rounded-xl bg-muted/30 p-3 ring-1 ring-border/60">
                    <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{f.department === "automotive" ? "Package shipping (not used for vehicles)" : "Package and shipping"}</p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                      <label className={`${LABEL} col-span-2 sm:col-span-2`}>Package
                        <select aria-label="Package" className={FIELD} value={f.shippingPreset} onChange={(e) => { const v = e.target.value as ShipPreset; set({ shippingPreset: v, weightOz: ({ stamp: "1", pwe: "1", bubble: "4", small_box: "10" })[v] }); }}>
                          <option value="stamp">Stamp (single card)</option><option value="pwe">Plain envelope (1–3 cards)</option><option value="bubble">Bubble mailer</option><option value="small_box">Small box</option>
                        </select>
                      </label>
                      <label className={LABEL}>Weight (oz)<input type="number" min="0.1" step="0.1" aria-label="Weight in ounces" className={FIELD} value={f.weightOz} onChange={(e) => set({ weightOz: e.target.value })} /></label>
                      <label className={LABEL}>Length (in)<input type="number" min="0.1" step="0.1" aria-label="Length in inches" className={FIELD} value={f.dims.l} onChange={(e) => set({ dims: { ...f.dims, l: e.target.value } })} /></label>
                      <label className={LABEL}>Width (in)<input type="number" min="0.1" step="0.1" aria-label="Width in inches" className={FIELD} value={f.dims.w} onChange={(e) => set({ dims: { ...f.dims, w: e.target.value } })} /></label>
                      <label className={LABEL}>Height (in)<input type="number" min="0.1" step="0.1" aria-label="Height in inches" className={FIELD} value={f.dims.h} onChange={(e) => set({ dims: { ...f.dims, h: e.target.value } })} /></label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={estimating || !f.title.trim()} onClick={async () => {
                        setEstimating(true);
                        try {
                          const r = await estimatePkg({ data: { title: f.title.trim().slice(0, 200), category: f.category, department: f.department, description: f.desc.slice(0, 1500) } });
                          set({ weightOz: String(r.weightOz), dims: { l: String(r.lengthIn), w: String(r.widthIn), h: String(r.heightIn) }, shippingPreset: r.weightOz > 8 || r.heightIn > 2 ? "small_box" : r.kind === "single_card" ? "stamp" : "bubble" });
                          setPkgSource(r.source);
                        } catch { toast.error("Couldn't estimate the package — enter the size yourself."); } finally { setEstimating(false); }
                      }}><Sparkles className="h-4 w-4" />{estimating ? "Estimating…" : "Estimate package with AI"}</Button>
                      {pkgSource && <p className="text-[11px] text-muted-foreground">{pkgSource === "ai" ? "AI estimate filled in" : "Typical size filled in"} — check it against your real package and correct anything that's off.</p>}
                    </div>
                    {(() => {
                      const price = Math.round((Number(f.buyNowPrice) || Number(f.auctionStart) || 0) * 100);
                      const parcel = { weightOz: Number(f.weightOz) || undefined, lengthIn: Number(f.dims.l) || undefined, widthIn: Number(f.dims.w) || undefined, heightIn: Number(f.dims.h) || undefined } as any;
                      const pick = "rounded-lg px-3 py-2 text-left text-xs font-semibold ring-1 transition";
                      if (isCard) {
                        const mailerCarrier = f.shippingPreset === "bubble" || f.shippingPreset === "small_box" ? carrierCents : null;
                        const quoteCard = (c: CardShipOption) => quoteShipping([{ kind: shipKind, quantity: 1, valueCents: price, cardShip: c, envelopeStiff: c === "standard" && f.envelopeStiff }], { carrierCents: mailerCarrier });
                        const mustTrack = quoteCard("standard").tracked;
                        const chosen: CardShipOption = mustTrack && f.cardShip === "tracked" ? "standard" : f.cardShip;
                        const opts: [CardShipOption, string][] = mustTrack
                          ? [["standard", `Tracked mailer · buyer pays about ${usd(quoteCard("standard").postageCents)}`], ["free", "Free shipping · you pay postage"]]
                          : [["standard", `Top loader · buyer pays ${usd(quoteCard("standard").postageCents)}`], ["tracked", `Tracked mailer · buyer pays about ${usd(quoteCard("tracked").postageCents)}`], ["free", "Free shipping · you pay postage"]];
                        return (
                          <div data-testid="card-shipping" className="space-y-2">
                            <p className="text-sm font-bold">How this card ships</p>
                            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Card shipping">
                              {opts.map(([m, label]) => <button key={m} type="button" role="radio" aria-checked={chosen === m} onClick={() => set({ cardShip: m })} className={`${pick} ${chosen === m ? "bg-gold/10 ring-gold" : "bg-background ring-border/60"}`}>{label}</button>)}
                            </div>
                            {mustTrack && <p className="text-xs text-muted-foreground">Cards worth $20 or more always ship in a tracked bubble mailer.</p>}
                            {chosen === "standard" && !mustTrack && <p className="text-xs text-muted-foreground">1–2 cards in top loaders cost the buyer $0.80 in total; more cards cost more by weight, and up to 6 fit a letter envelope. Envelope orders have no tracking.</p>}
                            {chosen === "standard" && !mustTrack && (
                              <label className="flex items-start gap-2 rounded-lg bg-muted/40 p-2 text-xs">
                                <input type="checkbox" data-testid="envelope-stiff-listing" checked={f.envelopeStiff} onChange={(e) => set({ envelopeStiff: e.target.checked })} className="mt-0.5 h-4 w-4 accent-primary" />
                                <span><span className="font-semibold">The packed envelope will be stiff and will not bend.</span> USPS sorts stiff envelopes by hand and charges {usd(NONMACHINABLE_SURCHARGE_CENTS)} more, which the buyer then pays. A card in a top loader usually still bends enough, so leave this off unless you add cardboard or other rigid packing. If you leave it off and the envelope turns out stiff, the extra postage is yours to pay.</span>
                              </label>
                            )}
                            {chosen === "free" && <p role="alert" className="text-xs font-semibold text-destructive">Free shipping: the buyer pays $0.00 and you pay the postage yourself — about {usd(quoteCard("free").postageCents)} for this card.</p>}
                            <p className="text-xs text-muted-foreground">Card shipping follows the PullBid Live card rates; there is no amount to type. Buyers who order several cards from you pay one combined charge.</p>
                          </div>
                        );
                      }
                      const rec = quoteShipping([{ kind: shipKind, quantity: 1, valueCents: price, parcel }], { carrierCents });
                      const chosenCents = f.shipMode === "free" ? 0 : f.shipMode === "carrier" ? rec.postageCents : Math.round((Number(f.shippingPrice) || 0) * 100);
                      const gap = Math.max(0, rec.postageCents - chosenCents);
                      const opts: [ShipMode, string][] = [["carrier", "Carrier rate at checkout"], ["recommended", `Recommended (${usd(rec.postageCents)})`], ["flat", "My own price"], ["free", "Free shipping"]];
                      return (
                        <div data-testid="package-shipping" className="space-y-2">
                          <p className="text-sm"><span className="font-bold">Recommended shipping: {usd(rec.postageCents)}</span> — estimated real postage{rec.packages > 1 ? ` for ${rec.packages} packages` : ""}. You decide what the buyer pays.</p>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Shipping price">
                            {opts.map(([m, label]) => <button key={m} type="button" role="radio" aria-checked={f.shipMode === m} onClick={() => set({ shipMode: m, ...(m === "recommended" ? { shippingPrice: (rec.postageCents / 100).toFixed(2) } : {}) })} className={`${pick} ${f.shipMode === m ? "bg-gold/10 ring-gold" : "bg-background ring-border/60"}`}>{label}</button>)}
                          </div>
                          {(f.shipMode === "flat" || f.shipMode === "recommended") && (
                            <label className={LABEL}>Buyer pays for shipping ($)
                              <input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Buyer shipping price" className={FIELD} value={f.shippingPrice} onChange={(e) => set({ shipMode: "flat", shippingPrice: e.target.value })} />
                            </label>
                          )}
                          {gap > 0 && <p role="alert" className="text-xs font-semibold text-destructive">Estimated postage is {usd(rec.postageCents)}. With this price you would pay about {usd(gap)} of it yourself.</p>}
                          <p className="text-xs text-muted-foreground">Buyers who order several items from you pay one combined shipping charge.</p>
                        </div>
                      );
                    })()}
                    <ShippingEstimator quoteFor={{ kind: "self" }} presetKey={f.shippingPreset} weightOz={Number(f.weightOz) || undefined} lengthIn={Number(f.dims.l) || undefined} widthIn={Number(f.dims.w) || undefined} heightIn={Number(f.dims.h) || undefined} buyerCountry="US"
                      onResolved={(r) => setCarrierCents(r.isInternational ? null : Math.round(r.amountUsd * 100))} />
                  </div>
                )}
              </Section>

              <Section id="specifics" title={cards ? "Card & Collectible Details" : "Item Specifics"} hint="Details that help the right buyer find this item." done={done.specifics}>
                {cards && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={LABEL}>Set<input aria-label="Card set" maxLength={120} className={FIELD} placeholder="e.g. Fossil" value={f.tcgSet} onChange={(e) => set({ tcgSet: e.target.value })} /></label>
                    <label className={LABEL}>Card number<input aria-label="Card number" maxLength={40} className={FIELD} placeholder="e.g. 4/62" value={f.tcgNumber} onChange={(e) => set({ tcgNumber: e.target.value })} /></label>
                    <label className={LABEL}>Year<input aria-label="Card year" maxLength={10} inputMode="numeric" className={FIELD} placeholder="e.g. 1999" value={f.tcgYear} onChange={(e) => set({ tcgYear: e.target.value })} /></label>
                  </div>
                )}
                <MarketplaceProductDetails part="specifics" omit={cards ? ["grading_company"] : []} department={f.department} category={f.category} details={f.productDetails} onChange={(department, category, productDetails) => set({ department, category, productDetails })} />
                {cards && (
                  <div className="rounded-xl bg-card p-3 ring-1 ring-border/60">
                    <p className="mb-2 text-sm font-bold">Grading certificate <span className="font-normal text-muted-foreground">(optional)</span></p>
                    <p className="mb-2 text-xs text-muted-foreground">Choose the grading company once here; type the grade above. Scan the certificate's barcode or QR code, or enter the number.</p>
                    <CertificateVerification value={f.certificate} onChange={(certificate) => set({ certificate })} />
                  </div>
                )}
              </Section>

              <Section id="settings" title="Listing Settings" hint="How long it runs and who can see it." done={done.settings}>
                {mode === "create" ? (
                  <label className={`${LABEL} max-w-xs`}>Listing length
                    <select aria-label="Listing length" className={FIELD} value={f.durationDays} onChange={(e) => set({ durationDays: e.target.value })}>{LISTING_DURATIONS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>
                  </label>
                ) : listing && (
                  <div className="space-y-3 text-sm">
                    <p>{Date.parse(listing.expires_at) > Date.now() ? <>Runs until <b>{new Date(listing.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</b>.</> : <>This listing <b>expired</b> on {new Date(listing.expires_at).toLocaleDateString()}.</>}</p>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-card p-3 ring-1 ring-border/60">
                      <input type="checkbox" aria-label="Run for 30 more days from today" className="size-5 accent-[var(--gold)]" checked={f.extend} onChange={(e) => set({ extend: e.target.checked })} />
                      <span className="min-w-0"><span className="block font-semibold">Run for 30 days from today</span><span className="block text-xs text-muted-foreground">Renews the listing when you save.</span></span>
                    </label>
                  </div>
                )}
                <p className="rounded-xl bg-card p-3 text-xs text-muted-foreground ring-1 ring-border/60">
                  {mode === "create" || isDraftRow ? "Publishing sends the listing through a quick automatic safety review; most go public right away. Save as a draft to finish later — drafts are only visible to you." : listing?.visibility === "private" ? "This listing is paused and hidden from buyers. Resume it from My Listings." : "This listing is public. Pause or delete it from My Listings."}
                </p>
              </Section>
            </fieldset>
          </div>
        </div>
      </div>

      {/* Save bar: always on screen */}
      <footer data-testid="listing-editor-actions" className="shrink-0 border-t border-gold/25 bg-background/95 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:sticky lg:bottom-0 lg:z-20 lg:mx-auto lg:max-w-6xl lg:rounded-b-2xl lg:border-x lg:border-b lg:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <p role={problem ? "alert" : undefined} className={`min-w-0 flex-1 basis-full truncate text-xs sm:basis-0 ${problem ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{problem ? problem.message : statusNote}</p>
          <Button type="button" variant="ghost" onClick={cancel} disabled={!!busy}><X className="h-4 w-4" />Cancel</Button>
          {mode === "create" && <Button type="button" variant="outline" onClick={() => void submit("draft")} disabled={!!busy}>{busy === "draft" ? "Saving…" : "Save as Draft"}</Button>}
          {mode === "create" && <Button type="button" className="bg-gold font-bold text-gold-foreground hover:bg-gold/90" onClick={() => void submit("publish")} disabled={!!busy}>{busy === "publish" ? "Publishing…" : "List Your Item"}</Button>}
          {mode === "edit" && <Button type="button" variant={isDraftRow ? "outline" : "default"} className={isDraftRow ? "" : "bg-gold font-bold text-gold-foreground hover:bg-gold/90"} onClick={() => void submit("save")} disabled={!!busy || closed || (!dirty && !isDraftRow)}>{busy === "save" ? "Saving…" : isDraftRow ? "Save as Draft" : "Save changes"}</Button>}
          {isDraftRow && <Button type="button" className="bg-gold font-bold text-gold-foreground hover:bg-gold/90" onClick={() => void submit("publish")} disabled={!!busy || closed}>{busy === "publish" ? "Publishing…" : "Save and publish"}</Button>}
        </div>
      </footer>

      {scanning && (
        <Suspense fallback={null}>
          <CardScanner allowMulti={false} onClose={() => setScanning(false)}
            onResult={(r: any) => { if (r.image && !validateListingImage(r.image)) setF((prev) => (prev.photos.includes(r.image) || prev.photos.length >= 10 ? prev : { ...prev, photos: [...prev.photos, r.image] })); applyId(r); setScanning(false); toast.success(`Identified: ${r.name}`); }}
            onAction={(action: string, r: any) => {
              if (r.image && !validateListingImage(r.image)) setF((prev) => (prev.photos.includes(r.image) || prev.photos.length >= 10 ? prev : { ...prev, photos: [...prev.photos, r.image] }));
              applyId(r);
              if (!priceLocked && action === "auction") set({ auction: true, buyNow: false });
              else if (!priceLocked && action === "offer") set({ offers: true, buyNow: false, auction: false });
              setScanning(false);
              toast.success("Details filled in — review and save");
            }} />
        </Suspense>
      )}
    </div>
  );
}
