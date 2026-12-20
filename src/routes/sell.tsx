import { sellerConnectReady } from "@/lib/connectStatus";
import { rememberBroadcastDevice, sellerCameraName } from "@/lib/liveCompanion";
import { getMyConnectStatus } from "@/lib/stripe-connect.functions";
import { StorageImage } from '@/components/StorageMedia';
import { PageTitle } from "@/components/PageKit";
import { Tag as HeroIcon } from "lucide-react";
import { CameraCheck } from "@/components/CameraCheck";
import { openCameraWithOptionalMic } from "@/lib/cameraOpen";
import { createShow } from "@/lib/liveCreate";
import { createFileRoute, useNavigate, Link, useHydrated } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readOwnVault } from "@/lib/ownVault";
import { useServerFn } from "@tanstack/react-start";
import { estimatePackage } from "@/lib/packageEstimate.functions";
import { classifyShipItem, quoteShipping, type CardShipOption } from "@/lib/shippingRules";
import { isBulkLot, lotFields, validateLot, validateStock, MAX_STOCK } from "@/lib/bulkLots";
import { screenListingFn } from "@/lib/trustSafety.functions";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
const CardScanner = lazy(() =>
  import("@/components/CardScanner").then((m) => ({ default: m.CardScanner })),
);
import { ListingPhotoManager } from "@/components/ListingPhotoManager";
import { validateListingPhotos } from "@/lib/listingPhotos";
import { VAULT_PHOTO_COLUMNS, realVaultPhotos, validateQueuePhotos, writeQueueWithPhotos } from "@/lib/queuePhotos";
import { CertificateVerification } from '@/components/CertificateVerification';
import { certificateNumber, type CertificateSubmission } from '@/lib/grading';
import { ShippingEstimator } from "@/components/ShippingEstimator";
import { LISTING_CATEGORIES } from "@/lib/listingCategories";
import { MarketplaceProductDetails } from "@/components/MarketplaceProductDetails";
import { validateProductDetails, type ProductDetails } from "@/lib/marketplaceDepartments";
import { validateListingImage } from "@/lib/listingDisplay";
import { useComposerDraft } from "@/hooks/useComposerDraft";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { isEmptyListingDraft, listingDraftFields } from "@/lib/composerDrafts";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { confirmOffPlatform } from "@/lib/offPlatformGuard";
import {
  Camera,
  Radio,
  Smartphone,
  Monitor,
  Check,
  Loader2,
  RefreshCw,
  ChevronLeft,
  Zap,
  Timer,
  Disc3,
  Package,
  Sparkles,
  Library,
} from "lucide-react";

type VaultPick = {
  id: string;
  name: string;
  image_url: string | null;
  estimated_value: number | null;
  tcg_set: string | null;
  tcg_number: string | null;
  // Per-card overrides set in the Pre-B list (step 4)
  starting_bid?: string;
  buy_now_price?: string;
  voice_trigger?: string;
};
import { type TcgTag } from "@/lib/streamTaxonomy";
import { LiveCategorySelect } from "@/components/live/LiveCategorySelect";
import { chosenCategories, primaryCategory } from "@/lib/liveCategories";
import { useTour } from "@/components/MascotGuide";
import { ProductAIIdentify } from "@/components/ProductAIIdentify";
import { SellerAgreementGate } from "@/components/SellerAgreementGate";
import { SellerVerificationGate } from "@/components/SellerVerificationGate";
import { useTutorialMode } from "@/lib/tutorialMode";
import { WatchTutorial } from "@/components/WatchTutorial";
import {
  releaseStudioCameraStreams,
  stashStudioCameraStreams,
  type StudioCameraHandoff,
} from "@/lib/studioCameraHandoff";
import { connectingStreamFields } from '@/lib/liveIngest';
import { disableProvisionedInput, invokeProvisionedInput, privateCredentialRow, obsCredentialRow, publicPlaybackFields, rollbackProvisionedStream, type ProvisionedLiveInput } from '@/lib/liveProvisioning';
import { backendInvoke } from '@/lib/backendInvoke';
import { cancelUnstartedStreamSafe } from '@/lib/liveCancel';
import { OBS_EVIDENCE_BLOCKED, mayStartShow, readObsEvidenceAck, saveObsEvidenceAck, tabStore } from '@/lib/obsEvidenceNotice';
import { ObsEvidenceNotice } from '@/components/live/ObsEvidenceNotice';
import { sellCreateSearch } from '@/lib/createMenu';

export const Route = createFileRoute("/sell")({ component: Sell, validateSearch: sellCreateSearch, head: () => ({ meta: [{ title: "Sell products — PullBid Live" }, { name: "description", content: "List products and collectibles on PullBid Live." }, { property: "og:title", content: "Sell products — PullBid Live" }, { property: "og:description", content: "List products and collectibles on PullBid Live." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }) });

type Condition = "NM" | "LP" | "MP" | "Damaged";
const NO_DRAFT_FILES: never[] = [];
type ConditionPrices = { NM?: number; LP?: number; MP?: number; Damaged?: number };

// Same condition-based pricing helper used by the Vault, so listing
// prices and vault prices stay in sync regardless of where AI ID runs.
function priceFor(cond: Condition, base: number, cp: ConditionPrices | null | undefined): number {
  if (cp && cp[cond] && Number(cp[cond])) return Number(cp[cond]);
  const mult = cond === "NM" ? 1 : cond === "LP" ? 0.85 : cond === "MP" ? 0.6 : 0.25;
  return Math.max(0.5, Math.round(base * mult * 100) / 100);
}

function Sell() {
  useTxLanguage();
  const hydrated = useHydrated();
  const { user, profile } = useAuth();
  const tutorial = useTutorialMode();
  const nav = useNavigate();
  const screenListing = useServerFn(screenListingFn);
  const estimatePkg = useServerFn(estimatePackage);
  const { triggerOnce } = useTour();
  useEffect(() => {
    triggerOnce("seller-welcome");
  }, [triggerOnce]);
  const [tab, setTab] = useState<"live" | "listing">("live");
  const createIntent = Route.useSearch().create;
  useEffect(() => {
    if (!user || createIntent !== "listing") return;
    // Listings are created in the full-page editor.
    void nav({ to: "/listings/new", replace: true });
  }, [user?.id, createIntent, nav]);
  const [sellerStatus, setSellerStatus] = useState<string | null>(null);
  const [sellerCheckedFor, setSellerCheckedFor] = useState<string | null>(null);
  const [stripeReady, setStripeReady] = useState<boolean | null>(null);
  const [shopName, setShopName] = useState<string | null | undefined>(undefined);

  // Live form
  const [streamTitle, setStreamTitle] = useState("");
  const [streamDesc, setStreamDesc] = useState("");
  const [startingBid, setStartingBid] = useState("1");
  const [timerMin, setTimerMin] = useState("10");
  const [minIncrement, setMinIncrement] = useState("1");
  const [defaultCondition, setDefaultCondition] = useState<"NM" | "LP" | "MP" | "Damaged">("NM");
  const [quickStart, setQuickStart] = useState(true);
  const [defaultTimerSec, setDefaultTimerSec] = useState("30");
  const [useObs, setUseObs] = useState(false);
  // OBS sale shows: the seller must tick the sale-evidence notice before starting or scheduling.
  const [obsEvidenceAck, setObsEvidenceAckState] = useState(false);
  useEffect(() => { setObsEvidenceAckState(readObsEvidenceAck(user?.id, tabStore())); }, [user?.id]);
  const setObsEvidenceAck = (v: boolean) => { setObsEvidenceAckState(v); saveObsEvidenceAck(user?.id, tabStore(), v); };
  const [useCompositor, setUseCompositor] = useState(false); // browser-side canvas compositor → WHIP
  // 6-step wizard state
  const [step, setStep] = useState(1);
  type StreamMethod = "phone" | "webcam" | "obs";
  const [streamMethod, setStreamMethod] = useState<StreamMethod>("phone");
  const [selectedCameraIds, setSelectedCameraIds] = useState<string[]>([]);
  type AuctionPreset =
    | "sudden_death"
    | "timed"
    | "wheel_spin"
    | "pull_box"
    | "mystery_pack"
    | "custom";
  const [auctionPreset, setAuctionPreset] = useState<AuctionPreset>("timed");
  // 🆕 Pre-live Mystery Break setup
  const [enableBreak, setEnableBreak] = useState(false);
  const [breakSlotCount, setBreakSlotCount] = useState("20");
  const [breakSlotPrice, setBreakSlotPrice] = useState("10");
  const [breakSlotPrefix, setBreakSlotPrefix] = useState("");
  const [streamCategory, setStreamCategory] = useState<string>("pokemon");
  const [tcgTags, setTcgTags] = useState<TcgTag[]>([]);
  const [hypeTags, setHypeTags] = useState<string[]>([]);
  const [prebidVaultPicks, setPrebidVaultPicks] = useState<VaultPick[]>([]);
  // Schedule vs go-live-now (set in step 6). Empty string = go live now.
  const [scheduledFor, setScheduledFor] = useState<string>("");
  const [recurrence, setRecurrence] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [recurrenceUntil, setRecurrenceUntil] = useState<string>("");

  // Listing form — independent toggles
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [tcgNumber, setTcgNumber] = useState(""); // 🆕 card number (optional)
  const [tcgSet, setTcgSet] = useState(""); // 🆕 from AI ID
  const [tcgYear, setTcgYear] = useState(""); // 🆕 from AI ID
  const [condition, setCondition] = useState<Condition>("NM"); // 🆕 required
  const [condPrices, setCondPrices] = useState<ConditionPrices | null>(null); // 🆕 from AI ID
  const [identifying, setIdentifying] = useState(false); // 🆕 AI identify in-flight
  const [scanning, setScanning] = useState(false); // 🆕 image scan modal
  const [enableBuyNow, setEnableBuyNow] = useState(true);
  const [enableAuction, setEnableAuction] = useState(false);
  const [enableOffers, setEnableOffers] = useState(false);
  const [enableTrades, setEnableTrades] = useState(false);
  const [tradeCardId, setTradeCardId] = useState("");
  const [tradeCards, setTradeCards] = useState<{ id: string; name: string }[]>([]);
  const [tradeCardsError, setTradeCardsError] = useState(false);
  const [creatingListing, setCreatingListing] = useState(false);
  const [buyNowPrice, setBuyNowPrice] = useState("");
  const [auctionStart, setAuctionStart] = useState("");
  const [auctionDays, setAuctionDays] = useState("3");
  const [shippingPrice, setShippingPrice] = useState("0");
  const [shippingPreset, setShippingPreset] = useState<"stamp" | "pwe" | "bubble" | "small_box">("bubble");
  const [weightOz, setWeightOz] = useState<string>("4");
  const [dims, setDims] = useState<{ l: string; w: string; h: string }>({ l: "", w: "", h: "" });
  const [estimatingPkg, setEstimatingPkg] = useState(false);
  const [pkgSource, setPkgSource] = useState<"ai" | "typical" | null>(null);
  const [shipMode, setShipMode] = useState<"recommended" | "carrier" | "free" | "flat">("carrier");
  const [carrierCents, setCarrierCents] = useState<number | null>(null);
  const [cardShip, setCardShip] = useState<CardShipOption>("standard");
  const [category, setCategory] = useState<string>("pokemon");
  const [department, setDepartment] = useState("collectibles");
  const [productDetails, setProductDetails] = useState<ProductDetails>({});
  const [stock, setStock] = useState("1");
  const [photos, setPhotos] = useState<string[]>([]);
  const [certificate, setCertificate] = useState<CertificateSubmission>({ grader: 'PSA', cert: '' });
  const imageUrl = photos[0] ?? "";
  const backImageUrl = photos[1] ?? "";

  useEffect(() => {
    setTradeCards([]); setTradeCardId(""); setTradeCardsError(false);
    if (!user || !enableTrades) return;
    let active = true;
    void supabase.from("vault_cards").select("id,name").eq("user_id", user.id)
      .eq("status", "available").eq("is_sold", false).eq("collection_only", false)
      .eq("visibility", "public").or("accept_trades.eq.true,trade_plus_cash.eq.true")
      .order("name").limit(500).then(({ data, error }) => {
        if (!active) return;
        setTradeCardsError(!!error); setTradeCards(data ?? []);
      });
    return () => { active = false; };
  }, [user?.id, enableTrades]);

  const readConnectStatus = useServerFn(getMyConnectStatus);
  // Load seller status
  useEffect(() => {
    if (tutorial) {
      setSellerStatus("approved");
      setStripeReady(true);
      setShopName("Demo Card Shop");
      return;
    }
    let active = true;
    setSellerStatus(null); setStripeReady(null); setShopName(null); setSellerCheckedFor(null);
    if (user) {
      void supabase.from("profiles").select("seller_status, shop_name").eq("id", user.id).maybeSingle().then(({ data }) => {
        if (!active) return;
        setSellerCheckedFor(user.id);
        setSellerStatus((data as any)?.seller_status || "none");
        setShopName((data as any)?.shop_name ?? null);
      });
      void readConnectStatus().then((status) => { if (active) setStripeReady(sellerConnectReady(status)); }).catch(() => { if (active) setStripeReady(false); });
    }
    return () => { active = false; };
  }, [user?.id, tutorial, readConnectStatus]);

  // 🆕 Re-price the listing whenever the seller changes Condition (NM/LP/MP/Damaged).
  useEffect(() => {
    if (department !== "collectibles" || !condPrices) return;
    const base = Number(condPrices.NM) || 0;
    if (!base) return;
    setBuyNowPrice(String(priceFor(condition, base, condPrices)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [condition, condPrices, department]);

  const gateSellerStatus = tutorial ? "approved" : sellerStatus;
  const gateStripeReady = tutorial ? true : stripeReady;
  const gateShopName = tutorial ? "Demo Card Shop" : shopName;

  if (!hydrated) return <p role="status" lang="en" className="p-8 text-center">Loading seller center…</p>;

  if (!user)
    return (
      <AppShell>
        <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
          <h1 className="text-xl font-bold">{tx("Live Auction")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{tx("Host a live show, sell items and take real-time bids. Sign in to get started.")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{tx("Just want to watch?")} <Link to="/live" className="font-semibold text-primary underline">{tx("See live shows")}</Link></p>
          <Link
            to="/auth"
            search={{ returnTo: "/sell" }}
            className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
          >
            {tx("Sign In")}
          </Link>
        </div>
      </AppShell>
    );

  if (!tutorial && (sellerCheckedFor !== user.id || sellerStatus === null || stripeReady === null)) return <AppShell><p role="status" className="p-8 text-center">{tx("Checking seller readiness…")}</p></AppShell>;

  if (gateSellerStatus && gateSellerStatus !== "approved")
    return (
      <AppShell>
        <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
          <h1 className="text-xl font-bold">{tx("Seller application required")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {gateSellerStatus === "pending"
              ? tx("Your application is awaiting admin approval.")
              : tx("Apply to sell from your profile after adding your mailing address. Identity verification is handled by Stripe Connect during payout setup.")}
          </p>
          <Link
            to="/profile"
            className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
          >
            {tx("Go to Profile")}
          </Link>
        </div>
      </AppShell>
    );

  if (gateSellerStatus === "approved" && gateStripeReady === false)
    return (
      <AppShell>
        <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
          <h1 className="text-xl font-bold">{tx("Connect payouts to start selling")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {tx("You need to connect your Stripe account to receive payments before you can list or go live.")}
          </p>
          <Link
            to="/payouts"
            className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
          >
            {tx("Connect Stripe")}
          </Link>
        </div>
      </AppShell>
    );

  if (gateSellerStatus === "approved" && gateShopName === null)
    return (
      <AppShell>
        <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
          <h1 className="text-xl font-bold">{tx("Claim your shop name")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {tx("Pick a unique shop name so buyers know who they're purchasing from. You can do this in your profile.")}
          </p>
          <Link
            to="/profile"
            className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
          >
            {tx("Go to Profile")}
          </Link>
        </div>
      </AppShell>
    );

  async function ensureSeller() {
    if (!profile?.is_seller)
      await supabase.from("profiles").update({ is_seller: true }).eq("id", user!.id);
  }

  async function startLive() {
    if (!user) return toast.error(tx("Sign in to start a live show"));
    if (!streamTitle.trim()) return toast.error(tx("Add a title"));
    if (!chosenCategories(tcgTags).length) return toast.error(tx("Pick at least one category"));
    if (!mayStartShow({ externalEncoder: useObs, isFlex: false, acknowledged: obsEvidenceAck })) return toast.error(OBS_EVIDENCE_BLOCKED);
    const isScheduled = !!scheduledFor;
    let scheduledIso: string | null = null;
    if (isScheduled) {
      const d = new Date(scheduledFor);
      if (isNaN(d.getTime())) return toast.error(tx("Pick a valid date/time"));
      if (d.getTime() < Date.now() - 60_000) return toast.error(tx("Scheduled time must be in the future"));
      scheduledIso = d.toISOString();
    }
    const cameraHandoffStreams: StudioCameraHandoff[] = [];
    // The camera check on this page lets go of the camera before the show takes it.
    try { window.dispatchEvent(new CustomEvent("pb:release-cameras")); } catch { /* older browsers */ }
    if (!isScheduled && useCompositor && selectedCameraIds.length > 0) {
      // Each chosen camera gets a second try (cameras often report "busy" while they warm up), and one camera
      // that still cannot start is left out instead of stopping a show whose other cameras work.
      let permissionBlocked = false;
      let leftOut = 0;
      for (const deviceId of selectedCameraIds.slice(0, 3)) {
        let stream: MediaStream | null = null;
        for (let attempt = 0; attempt < 2 && !stream && !permissionBlocked; attempt++) {
          try {
            // A microphone problem never stops the camera; the show's sound check reports it once live.
            stream = (await openCameraWithOptionalMic(
              (constraints) => navigator.mediaDevices.getUserMedia(constraints),
              { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
              cameraHandoffStreams.length === 0 ? { echoCancellation: true, noiseSuppression: true } : false,
            )).stream;
          } catch (error: unknown) {
            const name = (error as DOMException)?.name;
            if (name === "NotAllowedError" || name === "SecurityError") permissionBlocked = true;
            else if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
          }
        }
        if (permissionBlocked) break;
        if (!stream) { leftOut += 1; continue; }
        const videoTrack = stream.getVideoTracks()[0];
        const settings = videoTrack?.getSettings();
        const device = (await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[])).find(
          (d) => d.kind === "videoinput" && d.deviceId === (settings?.deviceId ?? deviceId),
        );
        cameraHandoffStreams.push({
          stream,
          label: sellerCameraName(videoTrack?.label || device?.label, cameraHandoffStreams.length + 1),
          deviceId: settings?.deviceId ?? deviceId,
          ...(device?.groupId ? { groupId: device.groupId } : {}),
        });
      }
      if (permissionBlocked || cameraHandoffStreams.length === 0) {
        releaseStudioCameraStreams(cameraHandoffStreams);
        toast.error(permissionBlocked
          ? "Camera permission was blocked. Allow camera access, then start live again."
          : "None of the chosen cameras could start. Close any other app using them, then start live again.");
        return;
      }
      if (leftOut > 0) toast.message(leftOut === 1 ? "One camera could not start and was left out. You can add it again from the camera panel during the show." : `${leftOut} cameras could not start and were left out. You can add them again from the camera panel during the show.`);
    }
    // Block if host already has an open (live or paused) stream
    const { data: openStream, error: openStreamError } = await supabase
      .from("live_streams")
      .select("id, mode, status")
      .eq("seller_id", user!.id)
      .in("status", ["live", "paused"])
      .maybeSingle();
    if (openStreamError) {
      releaseStudioCameraStreams(cameraHandoffStreams);
      return toast.error(tx("Could not check for an existing stream. No new stream was created."));
    }
    if (openStream) {
      releaseStudioCameraStreams(cameraHandoffStreams);
      toast.error(
        `You already have an open ${openStream.mode === "show_off" ? "Flex" : "live"} — end it first`,
      );
      return;
    }
    await ensureSeller();
    // Timer never starts on go-live — only starts when seller hits "Start Auction" inside the live page
    const ends_at: string | null = null;

    // Optional: provision OBS / Cloudflare Stream input (skip when scheduling)
    let cf: ProvisionedLiveInput | null = null;
    let cfPublic: { cf_playback_hls?: string } = {};
    if (!isScheduled && (useObs || useCompositor)) {
      try {
        cf = await invokeProvisionedInput(backendInvoke, streamTitle);
        cfPublic = publicPlaybackFields(cf);
      } catch (error) {
        releaseStudioCameraStreams(cameraHandoffStreams);
        toast.error(error instanceof Error ? error.message : "Could not set up Cloudflare Stream");
        return;
      }
    }
    const cleanupFailedSetup = async (streamId?: string) => {
      if (!cf) return;
      await rollbackProvisionedStream({
        inputId: cf.live_input_id,
        ...(streamId ? { streamId } : {}),
        deleteStream: async id => {
          await cancelUnstartedStreamSafe((fn, args) => supabase.rpc(fn as any, args), id);
        },
        disableInput: id => disableProvisionedInput(id, backendInvoke),
      });
    };

    const { data, error } = await createShow((row) => supabase.from("live_streams").insert(row as any), {
        seller_id: user.id,
        title: streamTitle,
        category: (() => { const parent = primaryCategory(tcgTags)?.parent; return parent && LISTING_CATEGORIES.some((c) => c.value === parent) ? parent : parent ? "other" : streamCategory || null; })(),
        stream_type: "auction",
        tcg_tags: tcgTags,
        item_description:
          [streamDesc, hypeTags.length ? `Tags: ${hypeTags.join(", ")}` : ""]
            .filter(Boolean)
            .join(" — ") || null,
        listing_type: "auction",
        starting_bid: Number(startingBid) || 1,
        current_bid: Number(startingBid) || 1,
        current_item: streamTitle,
        min_bid_increment: Number(minIncrement) || 1,
        ...(isScheduled || cf ? connectingStreamFields() : { status: 'live', is_active: true, started_at: new Date().toISOString() }),
        scheduled_for: scheduledIso,
        recurrence: isScheduled ? recurrence : "none",
        recurrence_until: isScheduled && recurrence !== "none" && recurrenceUntil
          ? new Date(recurrenceUntil).toISOString()
          : null,
        ends_at,
        quick_start_enabled: quickStart,
        default_timer_sec: Number(defaultTimerSec) || 30,
        default_starting_bid: Number(startingBid) || 1,
        default_condition: defaultCondition,
        ...(enableBreak
          ? {
              break_mode: "open",
              break_slot_count: Math.max(2, Math.min(50, Number(breakSlotCount) || 20)),
              break_slot_prefix: breakSlotPrefix.trim() || null,
              break_teams: Array.from(
                { length: Math.max(2, Math.min(50, Number(breakSlotCount) || 20)) },
                (_, i) => `${breakSlotPrefix.trim() || "#"}${i + 1}`,
              ),
            }
          : {}),
        ...cfPublic,
      });
    if (error) {
      releaseStudioCameraStreams(cameraHandoffStreams);
      try { await cleanupFailedSetup(); } catch (cleanupError) { return toast.error(cleanupError instanceof Error ? cleanupError.message : error.message); }
      return toast.error(error.message);
    }
    if (cf) {
      const credentials = privateCredentialRow(data.id, cf);
      const credentialRow = useObs ? obsCredentialRow(data.id, credentials) : credentials;
      const { error: credentialError } = await supabase.from("live_stream_credentials").insert({
        stream_id: credentialRow.stream_id,
        cf_live_input_id: credentialRow.cf_live_input_id,
        cf_rtmps_url: credentialRow.cf_rtmps_url,
        cf_stream_key: credentialRow.cf_stream_key,
        cf_whip_url: credentialRow.cf_whip_url,
      }).select('stream_id').single();
      if (credentialError) {
        releaseStudioCameraStreams(cameraHandoffStreams);
        try { await cleanupFailedSetup(data.id); } catch (cleanupError) { return toast.error(cleanupError instanceof Error ? cleanupError.message : credentialError.message); }
        return toast.error(`Stream setup was rolled back because private credentials could not be saved: ${credentialError.message}`);
      }
    }
    if (!isScheduled && useCompositor && selectedCameraIds.length > 0) {
      if (cameraHandoffStreams.length > 0) stashStudioCameraStreams(data.id, cameraHandoffStreams);
      window.sessionStorage.setItem(
        `studio:${data.id}:cameraDeviceIds`,
        JSON.stringify(selectedCameraIds.slice(0, 3)),
      );
    }
    // Seed Pre-B queue with cards the host picked from their vault during setup.
    // Re-check vault status so anything already sold/won elsewhere is excluded.
    if (prebidVaultPicks.length > 0) {
      const ids = prebidVaultPicks.map((v) => v.id);
      const { data: stillAvail } = await supabase
        .from("vault_cards")
        .select(`id, ${VAULT_PHOTO_COLUMNS}`)
        .in("id", ids)
        .eq("status", "available");
      const availRows = new Map(((stillAvail as any[]) || []).map((r) => [r.id as string, realVaultPhotos(r)]));
      const available = prebidVaultPicks.filter((v) => availRows.has(v.id));
      const skipped = prebidVaultPicks.length - available.length;
      if (skipped > 0) toast.message(`${skipped} card(s) skipped — already sold`);
      // Items sold live need 2–10 real photos, never AI images.
      const picks = available.filter((v) => validateQueuePhotos(availRows.get(v.id) ?? []) === null);
      const noPhotos = available.length - picks.length;
      if (noPhotos > 0) toast.message(`${noPhotos} card(s) not added to your queue — they need at least 2 real photos (front and back). Add them from the show with photos.`, { duration: 8000 });
      const rows = picks.map((v, i) => {
        const val = Number(v.estimated_value || 0);
        const startFromOverride = Number(v.starting_bid);
        const start = Number.isFinite(startFromOverride) && startFromOverride > 0
          ? startFromOverride
          : (val > 0 ? Math.max(1, Math.floor(val * 0.5)) : 1);
        const bnOverride = Number(v.buy_now_price);
        const buyNow = Number.isFinite(bnOverride) && bnOverride > 0
          ? bnOverride
          : (val > 0 ? val : null);
        const title = [v.name, v.tcg_set, v.tcg_number].filter(Boolean).join(" · ") || v.name;
        return {
          stream_id: data.id,
          host_id: user!.id,
          position: i,
          title,
          quantity: 1,
          image_url: availRows.get(v.id)?.[0] ?? null,
          photos: availRows.get(v.id) ?? [],
          sale_type: "prebid",
          starting_bid: start,
          duration_seconds: Number(defaultTimerSec) || 30,
          snipe_price: buyNow,
          buy_now_price: buyNow,
          voice_trigger: v.voice_trigger?.trim() || null,
          vault_card_id: v.id,
        };
      });
      if (rows.length > 0) {
        const { error: qErr } = await writeQueueWithPhotos(rows, (r) => supabase.from("auction_queue" as any).insert(r as any));
        if (qErr) toast.error(`Pre-B seeding: ${qErr.message}`);
      }
    }
    if (isScheduled) {
      toast.success(`Scheduled for ${new Date(scheduledIso!).toLocaleString()}`);
      nav({ to: "/my-listings" });
      return;
    }
    // Follower notifications wait for confirmed ingest on the host page.
    // This device starts the broadcast, so it is the host from the first moment (never a companion of itself).
    if (useCompositor && !isScheduled) { try { rememberBroadcastDevice(data.id, window.localStorage); } catch { /* the show page asks the video service instead */ } }
    nav({ to: "/live/$id", params: { id: data.id } });
  }

  const shipKind = classifyShipItem({ category, department, title, gradingCompany: department === "collectibles" && certificate.cert.trim() ? certificate.grader : null, bulkLot: isBulkLot(productDetails) });
  const isCardListing = shipKind === "single_card";

  // 🆕 AI identify (TEXT) — same flow as the Vault. Stores condition_prices so
  // the buy-now price auto-recomputes when the seller switches condition.
  async function aiIdentify() {
    const q = title.trim() || desc.trim() || tcgNumber.trim();
    if (!q) return toast.error(tx("Type a card name, number, or description first"));
    setIdentifying(true);
    try {
      const { data, error } = await supabase.functions.invoke("identify-card", {
        body: {
          query: [
            q,
            tcgNumber && `#${tcgNumber}`,
            tcgSet && `set: ${tcgSet}`,
            tcgYear && `year: ${tcgYear}`,
          ]
            .filter(Boolean)
            .join(" "),
        },
      });
      if (error) throw error;
      applyIdResult(data);
      toast.success(`Identified: ${data?.name || q}${data?.set ? ` • ${data.set}` : ""}`);
    } catch (e: any) {
      toast.error(e.message || "Identify failed");
    } finally {
      setIdentifying(false);
    }
  }

  // 🆕 IMAGE-based identify — same engine as the Vault scanner. The seller
  // snaps the card with their camera; we run scan-card and apply the result.
  function onScanResult(r: {
    name: string;
    category: string;
    trend: string;
    image: string;
    set?: string;
    year?: string;
    tcg_number?: string;
    estimated_value?: number;
    condition_prices?: ConditionPrices;
  }) {
    if (r.image && !validateListingImage(r.image)) setPhotos((p) => p.includes(r.image) || p.length >= 10 ? p : [...p, r.image]);
    applyIdResult(r);
    setScanning(false);
    toast.success(`Identified: ${r.name}`);
  }

  // Shared "apply identification result to the form" used by both text & image flows.
  async function applyIdResult(d: any) {
    if (!d) return;
    if (d.name) setTitle(d.name);
    if (d.tcg_number && !tcgNumber) setTcgNumber(d.tcg_number);
    if (d.set && !tcgSet) setTcgSet(d.set);
    if (d.year && !tcgYear) setTcgYear(String(d.year));
    if (!desc.trim()) {
      const parts = [
        d.category,
        d.set,
        d.year && `(${d.year})`,
        d.tcg_number && `#${d.tcg_number}`,
      ].filter(Boolean);
      if (parts.length) setDesc(parts.join(" • "));
    }
    const cp: ConditionPrices | null = d.condition_prices || null;
    setCondPrices(cp);
    const base = Number(d.estimated_value) || Number(cp?.NM) || 0;
    if (base) setBuyNowPrice(String(priceFor(condition, base, cp)));
    // AI-generated images are never used for sale/trade listings.
  }

  const Toggle = ({
    label,
    hint,
    on,
    set,
  }: {
    label: string;
    hint?: string;
    on: boolean;
    set: (v: boolean) => void;
  }) => (
    <label className="flex cursor-pointer items-start justify-between gap-3 pb-panel p-3">
      <div>
        <p className="text-sm font-semibold">{label}</p>
        {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      </div>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => set(e.target.checked)}
        className="mt-1 h-5 w-5"
      />
    </label>
  );

  return (
    <SellerAgreementGate>
    <SellerVerificationGate>
      <AppShell>
        <div className="px-4 py-4 pb-40">
          <div className="pb-hero mb-4 flex items-center justify-between gap-3 p-4 sm:p-5">
            <PageTitle icon={HeroIcon} tone="primary" title={<>{tx("Sell")}</>} />
            <WatchTutorial routePath="/sell" label={tx("Watch tutorial")} />
          </div>
          <div className="mb-4 flex rounded-xl bg-card p-1">
            <button
              onClick={() => setTab("live")}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold ${tab === "live" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {tx("Go Live")}
            </button>
            <button
              onClick={() => void nav({ to: "/listings/new" })}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold ${tab === "listing" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {tx("List Item")}
            </button>
          </div>

          {tab === "live" ? (
            <LiveWizard
              step={step}
              setStep={setStep}
              streamTitle={streamTitle}
              setStreamTitle={setStreamTitle}
              streamCategory={streamCategory}
              setStreamCategory={setStreamCategory}
              tcgTags={tcgTags}
              setTcgTags={setTcgTags}
              sellerId={user?.id ?? null}
              streamMethod={streamMethod}
              setStreamMethod={setStreamMethod}
              selectedCameraIds={selectedCameraIds}
              setSelectedCameraIds={setSelectedCameraIds}
              useObs={useObs}
              setUseObs={setUseObs}
              obsEvidenceAck={obsEvidenceAck}
              setObsEvidenceAck={setObsEvidenceAck}
              useCompositor={useCompositor}
              setUseCompositor={setUseCompositor}
              startingBid={startingBid}
              setStartingBid={setStartingBid}
              minIncrement={minIncrement}
              setMinIncrement={setMinIncrement}
              defaultTimerSec={defaultTimerSec}
              setDefaultTimerSec={setDefaultTimerSec}
              defaultCondition={defaultCondition}
              setDefaultCondition={setDefaultCondition}
              quickStart={quickStart}
              setQuickStart={setQuickStart}
              auctionPreset={auctionPreset}
              setAuctionPreset={setAuctionPreset}
              enableBreak={enableBreak}
              setEnableBreak={setEnableBreak}
              breakSlotCount={breakSlotCount}
              setBreakSlotCount={setBreakSlotCount}
              breakSlotPrice={breakSlotPrice}
              setBreakSlotPrice={setBreakSlotPrice}
              breakSlotPrefix={breakSlotPrefix}
              setBreakSlotPrefix={setBreakSlotPrefix}
              streamDesc={streamDesc}
              setStreamDesc={setStreamDesc}
              hostId={user?.id || ""}
              prebidVaultPicks={prebidVaultPicks}
              setPrebidVaultPicks={setPrebidVaultPicks}
              scheduledFor={scheduledFor}
              setScheduledFor={setScheduledFor}
              recurrence={recurrence}
              setRecurrence={setRecurrence}
              recurrenceUntil={recurrenceUntil}
              setRecurrenceUntil={setRecurrenceUntil}
              startLive={async () => {
                await startLive();
              }}
            />
          ) : (
            <p role="status" className="py-8 text-center text-sm text-muted-foreground">{tx("Opening the listing editor…")}</p>
          )}
        </div>
        {scanning && (
          <Suspense fallback={null}>
            <CardScanner
              allowMulti={false}
              onClose={() => setScanning(false)}
              onResult={onScanResult}
              onAction={(action, r) => {
                // Always auto-fill the form first
                if (r.image && !validateListingImage(r.image)) setPhotos((p) => p.includes(r.image) || p.length >= 10 ? p : [...p, r.image]);
                applyIdResult(r);
                if (action === "list") {
                  setEnableBuyNow(true);
                  setEnableAuction(false);
                  toast.success(tx("Listing details filled — review and post"));
                } else if (action === "auction") {
                  setEnableAuction(true);
                  setEnableBuyNow(false);
                  toast.success(tx("Auction details filled — set duration and post"));
                } else if (action === "offer") {
                  setEnableOffers(true);
                  setEnableBuyNow(false);
                  setEnableAuction(false);
                  toast.success(tx("Make Offer enabled — review and post"));
                } else if (action === "inventory") {
                  toast.success(tx("Card details filled — save to Vault from there"));
                } else if (action === "draft") {
                  try {
                    sessionStorage.setItem("pbl_sell_draft", JSON.stringify(r));
                    toast.success(tx("Draft saved"));
                  } catch {}
                }
                setScanning(false);
              }}
            />
          </Suspense>
        )}
      </AppShell>
    </SellerVerificationGate>
    </SellerAgreementGate>
  );
}

// =====================================================================
// 6-step Live Wizard — clean, mobile-first, big buttons.
// Step 1 → Title • 2 → Category • 3 → Method • 4 → Products
// Step 5 → Auction settings • 6 → Live preview & Go Live
// =====================================================================
type LiveWizardProps = {
  step: number;
  setStep: (n: number) => void;
  streamTitle: string;
  setStreamTitle: (v: string) => void;
  streamCategory: string;
  setStreamCategory: (v: string) => void;
  tcgTags: TcgTag[];
  setTcgTags: (fn: (cur: TcgTag[]) => TcgTag[]) => void;
  sellerId: string | null;
  streamMethod: "phone" | "webcam" | "obs";
  setStreamMethod: (m: "phone" | "webcam" | "obs") => void;
  selectedCameraIds: string[];
  setSelectedCameraIds: (ids: string[]) => void;
  useObs: boolean;
  setUseObs: (v: boolean) => void;
  obsEvidenceAck: boolean;
  setObsEvidenceAck: (v: boolean) => void;
  useCompositor: boolean;
  setUseCompositor: (v: boolean) => void;
  startingBid: string;
  setStartingBid: (v: string) => void;
  minIncrement: string;
  setMinIncrement: (v: string) => void;
  defaultTimerSec: string;
  setDefaultTimerSec: (v: string) => void;
  defaultCondition: "NM" | "LP" | "MP" | "Damaged";
  setDefaultCondition: (v: "NM" | "LP" | "MP" | "Damaged") => void;
  quickStart: boolean;
  setQuickStart: (v: boolean) => void;
  auctionPreset: "sudden_death" | "timed" | "wheel_spin" | "pull_box" | "mystery_pack" | "custom";
  setAuctionPreset: (v: LiveWizardProps["auctionPreset"]) => void;
  enableBreak: boolean;
  setEnableBreak: (v: boolean) => void;
  breakSlotCount: string;
  setBreakSlotCount: (v: string) => void;
  breakSlotPrice: string;
  setBreakSlotPrice: (v: string) => void;
  breakSlotPrefix: string;
  setBreakSlotPrefix: (v: string) => void;
  streamDesc: string;
  setStreamDesc: (v: string) => void;
  hostId: string;
  prebidVaultPicks: VaultPick[];
  setPrebidVaultPicks: (v: VaultPick[] | ((cur: VaultPick[]) => VaultPick[])) => void;
  scheduledFor: string;
  setScheduledFor: (v: string) => void;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  setRecurrence: (v: "none" | "daily" | "weekly" | "monthly") => void;
  recurrenceUntil: string;
  setRecurrenceUntil: (v: string) => void;
  startLive: () => Promise<void>;
};

function LiveWizard(p: LiveWizardProps) {
  useTxLanguage();
  const stepLabels = ["Title", "Category", "Method", "Products", "Settings", "Go Live"];
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraScanStatus, setCameraScanStatus] = useState<"idle" | "scanning" | "ready" | "error">(
    "idle",
  );
  const [cameraScanError, setCameraScanError] = useState<string | null>(null);
  const [vaultCards, setVaultCards] = useState<VaultPick[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [vaultLoaded, setVaultLoaded] = useState(false);
  const [vaultSearch, setVaultSearch] = useState("");

  useEffect(() => {
    if (p.step !== 4 || vaultLoaded || !p.hostId) return;
    setVaultLoading(true);
    void readOwnVault<any[]>(supabase, (src) => src
      .select("id, name, image_url, estimated_value, tcg_set, tcg_number, created_at")
      .eq("user_id", p.hostId)
      .eq("status", "available")
      .order("created_at", { ascending: false })
      .limit(500))
      .then(({ data }) => {
        setVaultCards(((data as any[]) || []) as VaultPick[]);
        setVaultLoaded(true);
        setVaultLoading(false);
      });
  }, [p.step, p.hostId, vaultLoaded]);

  const pickedIds = new Set(p.prebidVaultPicks.map((v) => v.id));
  function toggleVaultPick(card: VaultPick) {
    p.setPrebidVaultPicks((cur) =>
      cur.some((c) => c.id === card.id)
        ? cur.filter((c) => c.id !== card.id)
        : [...cur, { ...card, starting_bid: "", buy_now_price: "", voice_trigger: "" }],
    );
  }
  function updatePick(id: string, patch: Partial<VaultPick>) {
    p.setPrebidVaultPicks((cur) => cur.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }
  const filteredVault = (() => {
    const q = vaultSearch.trim().toLowerCase();
    if (!q) return vaultCards;
    return vaultCards.filter((v) =>
      [v.name, v.tcg_set, v.tcg_number].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  })();
  const total = stepLabels.length;
  const [oneScreen, setOneScreen] = useState(true);
  const [showMore, setShowMore] = useState(false);
  const canNext = (() => {
    if (p.step === 1) return p.streamTitle.trim().length >= 3;
    if (p.step === 2) return chosenCategories(p.tcgTags).length > 0;
    return true;
  })();

  function applyPreset(v: LiveWizardProps["auctionPreset"]) {
    p.setAuctionPreset(v);
    if (v === "sudden_death") {
      p.setDefaultTimerSec("10");
      p.setStartingBid("1");
      p.setMinIncrement("1");
      p.setQuickStart(true);
      p.setEnableBreak(false);
    } else if (v === "timed") {
      p.setDefaultTimerSec("30");
      p.setStartingBid("1");
      p.setMinIncrement("1");
      p.setQuickStart(true);
      p.setEnableBreak(false);
    } else if (v === "wheel_spin") {
      p.setDefaultTimerSec("20");
      p.setStartingBid("5");
      p.setMinIncrement("1");
      p.setEnableBreak(false);
    } else if (v === "pull_box") {
      p.setEnableBreak(true);
      p.setBreakSlotCount("20");
      p.setBreakSlotPrice("10");
      p.setQuickStart(false);
    } else if (v === "mystery_pack") {
      p.setEnableBreak(true);
      p.setBreakSlotCount("12");
      p.setBreakSlotPrice("5");
      p.setBreakSlotPrefix("Pack ");
      p.setQuickStart(false);
    }
  }

  async function scanBrowserCameras() {
    setCameraScanStatus("scanning");
    setCameraScanError(null);
    let probe: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
        throw new Error("This browser cannot list cameras. Try Chrome, Edge, Safari, or Firefox.");
      }
      if (typeof window !== "undefined" && window.isSecureContext === false) {
        throw new Error("Camera access requires HTTPS. Open the app via the secure URL.");
      }
      try {
        probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (e: any) {
        const name = e?.name || "";
        if (name === "NotReadableError" || name === "AbortError") {
          // Some browsers throw this while the camera is still warming up; keep scanning devices.
          await new Promise((r) => setTimeout(r, 400));
          try {
            probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } catch {}
        } else {
          throw e;
        }
      }
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === "videoinput",
      );
      setCameraDevices(devices);
      setCameraScanStatus("ready");
    } catch (error: any) {
      const name = error?.name || "";
      let message = error?.message || "Could not scan cameras";
      if (name === "NotAllowedError" || name === "SecurityError") {
        message =
          "Camera permission was blocked. Click the camera icon in your browser's address bar to allow it, then try again.";
      } else if (name === "NotFoundError") {
        message = "No camera found on this device.";
      } else if (name === "NotReadableError" || /could not start video/i.test(message)) {
        message =
          "The browser couldn't start the camera. Refresh, unplug/replug the camera, or choose a different camera if one is listed.";
      }
      setCameraScanError(message);
      setCameraScanStatus("error");
    } finally {
      probe?.getTracks().forEach((track) => track.stop());
    }
  }

  function togglePreselectedCamera(deviceId: string) {
    if (!deviceId) return;
    p.setSelectedCameraIds(
      p.selectedCameraIds.includes(deviceId)
        ? p.selectedCameraIds.filter((id) => id !== deviceId)
        : [...p.selectedCameraIds, deviceId].slice(0, 3),
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 pb-panel p-3">
        <div className="min-w-0">
          <p className="text-sm font-bold">{tx(oneScreen ? "🔴 Live Auction · Quick start" : "Step-by-step setup")}</p>
          <p className="text-[11px] text-muted-foreground">{tx(oneScreen ? "Live Auction = sell items and take real-time bids. Name it, pick a category, hit Go Live. Just want to hang out? Use Flex Live." : "Walk through every setting one screen at a time.")}</p>
        </div>
        <button type="button" onClick={() => { setOneScreen(!oneScreen); p.setStep(1); }} className="shrink-0 rounded-full bg-muted px-3 py-1.5 text-[11px] font-bold">
          {tx(oneScreen ? "Step-by-step" : "Quick mode")}
        </button>
      </div>
      {/* Stepper */}
      <div className={`${oneScreen ? "hidden" : "flex"} items-center justify-between gap-1`}>
        {stepLabels.map((label, i) => {
          const n = i + 1;
          const done = n < p.step;
          const active = n === p.step;
          return (
            <button
              key={label}
              type="button"
              onClick={() => n < p.step && p.setStep(n)}
              className={`flex flex-1 flex-col items-center gap-1 ${n > p.step ? "opacity-40" : ""}`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${done ? "bg-emerald-500 text-white" : active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : n}
              </span>
              <span
                className={`text-[9px] font-semibold ${active ? "text-foreground" : "text-muted-foreground"}`}
              >
                {tx(label)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Step body */}
      {(oneScreen || p.step === 1) && (
        <section className="space-y-3 pb-panel p-4">
          <div>
            <h2 className="text-base font-bold">{tx("What's your stream called?")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Buyers see this in the live feed. Be specific — “Friday PSA Reveal” beats “Cards”.")}
            </p>
          </div>
          <input
            data-tour="stream-title"
            autoFocus
            className="w-full rounded-xl bg-input px-4 py-4 text-base outline-none"
            placeholder={tx("e.g. Friday Pokémon $1 starts")}
            value={p.streamTitle}
            onChange={(e) => p.setStreamTitle(e.target.value)}
            maxLength={80}
          />
          <textarea
            className="w-full resize-none rounded-xl bg-input px-4 py-3 text-sm outline-none"
            rows={2}
            placeholder={tx("Description (optional)")}
            value={p.streamDesc}
            onChange={(e) => p.setStreamDesc(e.target.value)}
          />
        </section>
      )}

      {(oneScreen || p.step === 2) && (
        <section className="space-y-3 pb-panel p-4">
          <div>
            <h2 className="text-base font-bold">{tx("What are you selling?")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Cards, sneakers, tech, a garage clear-out — anything goes. Pick at least one so viewers can find you.")}
            </p>
          </div>
          <LiveCategorySelect value={p.tcgTags} onChange={(tags) => p.setTcgTags(() => tags as TcgTag[])} sellerId={p.sellerId} />
        </section>
      )}

      {oneScreen && (
        <button type="button" onClick={() => setShowMore(!showMore)} className="order-last w-full rounded-xl border border-dashed border-border py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground">
          {tx(showMore ? "Hide extra options" : "More options — camera, products & auction settings")}
        </button>
      )}

      {((oneScreen && showMore) || p.step === 3) && (
        <section className="space-y-3 pb-panel p-4">
          <div>
            <h2 className="text-base font-bold">{tx("How will you stream?")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Pick the easiest one for your setup. You can change this anytime.")}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <MethodCard
              active={p.streamMethod === "phone"}
              icon={<Smartphone className="h-5 w-5" />}
              title={tx("Phone camera")}
              hint={tx("Easiest. Hold up cards to your phone — no extra apps.")}
              badge="Recommended for new sellers"
              onClick={() => {
                p.setStreamMethod("phone");
                p.setUseObs(false);
                p.setUseCompositor(false);
              }}
            />
            <MethodCard
              active={p.streamMethod === "webcam"}
              icon={<Camera className="h-5 w-5" />}
              title={tx("Webcam / USB multi-cam studio")}
              hint={tx("Pick up to 3 laptop, USB, capture-card, or OBS Virtual Camera feeds before or during live.")}
              onClick={() => {
                p.setStreamMethod("webcam");
                p.setUseObs(false);
                p.setUseCompositor(true);
              }}
            />
            {p.streamMethod === "webcam" && (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold">{tx("Camera sources")}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {tx("Select up to 3 cameras now. You can add/switch cameras inside Live Studio too.")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={scanBrowserCameras}
                      disabled={cameraScanStatus === "scanning"}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-[11px] font-bold text-primary-foreground disabled:opacity-50"
                    >
                      {cameraScanStatus === "scanning" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {tx("Scan")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.open(window.location.href, "_blank", "noopener,noreferrer")
                      }
                      title={tx("Open in a new tab — bypasses the preview iframe so the browser can prompt for camera access")}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-2 text-[11px] font-bold"
                    >
                      {tx("↗ New tab")}
                    </button>
                  </div>
                </div>
                {typeof window !== "undefined" && window.self !== window.top && (
                  <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[10px] text-amber-700 dark:text-amber-300">
                    {tx("You're inside an embedded preview. Camera permission may be blocked here — click")} <b>{tx("↗ New tab")}</b> {tx("to run the studio in a normal browser tab.")}
                  </p>
                )}
                {cameraDevices.length > 0 ? (
                  <div className="space-y-1">
                    {cameraDevices.map((device, i) => {
                      const checked = p.selectedCameraIds.includes(device.deviceId);
                      const disabled = !checked && p.selectedCameraIds.length >= 3;
                      return (
                        <label
                          key={`${device.deviceId || device.groupId || "camera"}-${i}`}
                          className={`flex items-center gap-2 rounded-lg bg-background p-2 text-xs ${disabled ? "opacity-50" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => togglePreselectedCamera(device.deviceId)}
                            className="h-4 w-4 accent-primary"
                          />
                          <Camera className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate font-semibold">
                            {sellerCameraName(device.label, i + 1)}
                          </span>
                          {checked && (
                            <span className="text-[9px] font-bold text-primary">{tx("Queued")}</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-lg bg-background p-2 text-[10px] text-muted-foreground">
                    {tx("Click Scan and allow camera permission so the browser can show your laptop, USB, capture-card, and OBS Virtual Camera options.")}
                  </p>
                )}
                {cameraScanError && (
                  <p className="mt-2 text-[10px] text-destructive">{tx(cameraScanError)}</p>
                )}
              </div>
            )}
            <MethodCard
              active={p.streamMethod === "obs"}
              icon={<Monitor className="h-5 w-5" />}
              title={tx("OBS desktop")}
              hint={tx("Pro encoder, overlays, multi-source. Step-by-step setup in OBS Hub.")}
              onClick={() => {
                p.setStreamMethod("obs");
                p.setUseObs(true);
                p.setUseCompositor(false);
              }}
            />
          </div>
          {p.streamMethod === "obs" && (
            <Link
              to="/obs-hub"
              className="block rounded-xl border border-primary/30 bg-primary/5 p-3 text-center text-xs font-semibold text-primary"
            >
              {tx("Open OBS Streamer Hub →")}
            </Link>
          )}
          {p.streamMethod === "obs" && (
            <ObsEvidenceNotice id="obs-evidence-ack-method" acknowledged={p.obsEvidenceAck} onAcknowledge={p.setObsEvidenceAck} />
          )}
        </section>
      )}

      {((oneScreen && showMore) || p.step === 4) && (
        <section className="space-y-3 pb-panel p-4">
          <div>
            <h2 className="text-base font-bold">{tx("Set up Pre-B (optional)")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Pick cards from your Vault to seed your Pre-Bid Store. Viewers can bid before you go live. You can still scan more cards live.")}
            </p>
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] leading-snug text-amber-700 dark:text-amber-300">
              {tx("⚠️ Heads up: once a card is sold or won — anywhere (Pre-Bid, live auction, or marketplace) — it's automatically removed from your Vault, the Marketplace, and any scheduled Pre-Bid Stores. Please double-check before going live to make sure removed cards are no longer listed.")}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Library className="h-4 w-4 text-cyan-500" />
                {tx("Your Vault")}
                {vaultLoading && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
              </div>
              <span className="text-[10px] text-muted-foreground">
                {p.prebidVaultPicks.length} {tx("selected")}
              </span>
            </div>

            <input
              type="text"
              value={vaultSearch}
              onChange={(e) => setVaultSearch(e.target.value)}
              placeholder={tx("Search your vault by name, set, or number…")}
              className="mb-2 w-full rounded-lg bg-input px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-cyan-500/40"
            />

            {!vaultLoading && vaultCards.length === 0 && (
              <p className="rounded-md bg-muted/40 p-3 text-center text-[11px] text-muted-foreground">
                {tx("No vaulted cards yet. Add cards in your")}{" "}
                <Link to="/vault" className="font-bold text-primary underline">
                  {tx("Vault")}
                </Link>
                .
              </p>
            )}

            {vaultCards.length > 0 && (
              <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                {filteredVault.length === 0 && (
                  <p className="rounded-md bg-muted/40 p-2 text-center text-[11px] text-muted-foreground">
                    {tx("No matches for “")}{vaultSearch}&rdquo;
                  </p>
                )}
                {filteredVault.map((v) => {
                  const picked = pickedIds.has(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleVaultPick(v)}
                      className={`flex w-full items-center gap-2 rounded-lg border p-2 text-left transition ${
                        picked
                          ? "border-cyan-500 bg-cyan-500/5"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded border-2 ${
                          picked ? "border-cyan-500 bg-cyan-500 text-white" : "border-border"
                        }`}
                      >
                        {picked && <Check className="h-3 w-3" />}
                      </span>
                      {v.image_url ? (
                        <StorageImage
                          src={v.image_url}
                          alt={v.name}
                          className="h-10 w-8 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <div className="h-10 w-8 shrink-0 rounded bg-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{v.name}</p>
                        <p className="truncate text-[10px] text-muted-foreground">
                          {[v.tcg_set, v.tcg_number].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {v.estimated_value ? (
                        <span className="shrink-0 text-[11px] font-bold text-emerald-600">
                          ${Number(v.estimated_value).toFixed(0)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {p.prebidVaultPicks.length > 0 && (
            <div className="space-y-2 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                {tx("Pre-B queue ·")} {p.prebidVaultPicks.length} {tx("card")}{p.prebidVaultPicks.length === 1 ? "" : "s"}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {tx("Set a starting bid or Buy Now price per card. Add a voice trigger phrase to auto-pull the card on stream when you say it.")}
              </p>
              <div className="space-y-2">
                {p.prebidVaultPicks.map((v) => {
                  const suggestedStart =
                    v.estimated_value && v.estimated_value > 0
                      ? Math.max(1, Math.floor(Number(v.estimated_value) * 0.5))
                      : 1;
                  const suggestedBN = v.estimated_value ? Number(v.estimated_value) : 0;
                  return (
                    <div
                      key={v.id}
                      className="rounded-lg border border-border bg-background p-2"
                    >
                      <div className="mb-2 flex items-center gap-2">
                        {v.image_url ? (
                          <StorageImage
                            src={v.image_url}
                            alt={v.name}
                            className="h-10 w-8 rounded object-cover"
                          />
                        ) : (
                          <div className="h-10 w-8 rounded bg-muted" />
                        )}
                        <p className="flex-1 truncate text-xs font-semibold">{v.name}</p>
                        <button
                          type="button"
                          onClick={() => toggleVaultPick(v)}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title={tx("Remove from Pre-B")}
                        >
                          ✕
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-0.5 block text-[10px] font-bold text-muted-foreground">
                            {tx("Starting bid ($)")}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="1"
                            value={v.starting_bid ?? ""}
                            onChange={(e) =>
                              updatePick(v.id, { starting_bid: e.target.value })
                            }
                            placeholder={String(suggestedStart)}
                            className="w-full rounded-md bg-input px-2 py-1.5 text-xs outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-[10px] font-bold text-muted-foreground">
                            {tx("Buy Now ($)")}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="1"
                            value={v.buy_now_price ?? ""}
                            onChange={(e) =>
                              updatePick(v.id, { buy_now_price: e.target.value })
                            }
                            placeholder={suggestedBN > 0 ? String(suggestedBN) : "—"}
                            className="w-full rounded-md bg-input px-2 py-1.5 text-xs outline-none"
                          />
                        </label>
                      </div>
                      <label className="mt-2 block">
                        <span className="mb-0.5 block text-[10px] font-bold text-muted-foreground">
                          {tx("🎙️ Voice trigger (optional)")}
                        </span>
                        <input
                          type="text"
                          value={v.voice_trigger ?? ""}
                          onChange={(e) =>
                            updatePick(v.id, { voice_trigger: e.target.value })
                          }
                          placeholder={`e.g. "pull ${v.name.split(" ").slice(0, 2).join(" ")}"`}
                          className="w-full rounded-md bg-input px-2 py-1.5 text-xs outline-none"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-xl bg-muted/40 p-3 text-[12px] text-muted-foreground">
            ⚡ <b>{tx("Scan-to-start")}</b> {tx("is on by default. While live, scan a card to instantly run an auction with your saved settings.")}
          </div>
          <Link
            to="/my-listings"
            className="block rounded-xl border border-border bg-card p-3 text-center text-sm font-semibold"
          >
            {tx("Manage existing listings →")}
          </Link>
        </section>
      )}

      {((oneScreen && showMore) || p.step === 5) && (
        <section className="space-y-3 pb-panel p-4">
          <div>
            <h2 className="text-base font-bold">{tx("Auction settings")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Pick a preset to fill defaults, or fine-tune below.")}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <PresetCard
              active={p.auctionPreset === "sudden_death"}
              icon={<Zap className="h-4 w-4" />}
              label={tx("Sudden Death")}
              hint={tx("10s timer, $1 start, fast pace.")}
              onClick={() => applyPreset("sudden_death")}
            />
            <PresetCard
              active={p.auctionPreset === "timed"}
              icon={<Timer className="h-4 w-4" />}
              label={tx("Timed Auction")}
              hint={tx("30s timer, classic format.")}
              onClick={() => applyPreset("timed")}
            />
            <PresetCard
              active={p.auctionPreset === "wheel_spin"}
              icon={<Disc3 className="h-4 w-4" />}
              label={tx("Wheel Spin")}
              hint={tx("Spin to pick a winner card.")}
              onClick={() => applyPreset("wheel_spin")}
            />
            <PresetCard
              active={p.auctionPreset === "pull_box"}
              icon={<Package className="h-4 w-4" />}
              label={tx("Pull Box")}
              hint={tx("20 slots, $10 each. Random pulls.")}
              onClick={() => applyPreset("pull_box")}
            />
            <PresetCard
              active={p.auctionPreset === "mystery_pack"}
              icon={<Sparkles className="h-4 w-4" />}
              label={tx("Mystery Pack")}
              hint={tx("12 packs, $5 each. Surprise hits.")}
              onClick={() => applyPreset("mystery_pack")}
            />
            <PresetCard
              active={p.auctionPreset === "custom"}
              icon={<Radio className="h-4 w-4" />}
              label={tx("Custom")}
              hint={tx("Set every option yourself.")}
              onClick={() => applyPreset("custom")}
            />
          </div>

          <div className="space-y-2">
            <Field label={tx("Starting bid ($)")} hint={tx("Lowest amount viewers can bid first.")}>
              <input
                type="number"
                min="1"
                inputMode="numeric"
                className="w-full rounded-xl bg-input px-4 py-3 text-base outline-none"
                value={p.startingBid}
                onChange={(e) => p.setStartingBid(e.target.value)}
              />
            </Field>
            <Field
              label={tx("Bid timer (seconds)")}
              hint={tx("How long after each bid until the auction ends.")}
            >
              <div className="grid grid-cols-6 gap-1">
                {["5", "10", "15", "20", "30", "60"].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => p.setDefaultTimerSec(s)}
                    className={`min-h-11 rounded-lg text-sm font-bold ${p.defaultTimerSec === s ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                  >
                    {s}{tx("s")}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={tx("Min. bid increment ($)")} hint={tx("Smallest jump between bids.")}>
              <input
                type="number"
                min="1"
                inputMode="numeric"
                className="w-full rounded-xl bg-input px-4 py-3 text-base outline-none"
                value={p.minIncrement}
                onChange={(e) => p.setMinIncrement(e.target.value)}
              />
            </Field>
            <Field
              label={tx("Default condition")}
              hint={tx("Used for auto-priced auctions during scan-to-start.")}
            >
              <div className="grid grid-cols-4 gap-1">
                {(["NM", "LP", "MP", "Damaged"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => p.setDefaultCondition(c)}
                    className={`min-h-11 rounded-lg text-sm font-bold ${p.defaultCondition === c ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                  >
                    {tx(c)}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </section>
      )}

      {oneScreen && <CameraCheck />}
      {(oneScreen || p.step === 6) && (
        <section className="space-y-3 rounded-2xl border border-live/30 bg-live/5 p-4">
          <div>
            <h2 className="text-base font-bold">{tx("Ready to go live?")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("Quick preview before we start your stream.")}
            </p>
          </div>
          <ul className="space-y-2 rounded-xl bg-background/60 p-3 text-sm">
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Title")}</span>
              <span className="truncate font-semibold">{p.streamTitle || "—"}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Primary category")}</span>
              <span className="font-semibold">{primaryCategory(p.tcgTags)?.label ?? "—"}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Categories")}</span>
              <span className="text-right font-semibold">{chosenCategories(p.tcgTags).map((c) => c.label).join(", ") || "—"}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Method")}</span>
              <span className="font-semibold capitalize">{p.streamMethod}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Preset")}</span>
              <span className="font-semibold">{p.auctionPreset.replace("_", " ")}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Timer")}</span>
              <span className="font-semibold">{p.defaultTimerSec}{tx("s")}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-muted-foreground">{tx("Start bid")}</span>
              <span className="font-semibold">${p.startingBid}</span>
            </li>
          </ul>

          {/* Schedule vs Go Live now */}
          <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => p.setScheduledFor("")}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold ${
                  !p.scheduledFor
                    ? "bg-live text-live-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {tx("🔴 Go live now")}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!p.scheduledFor) {
                    const d = new Date(Date.now() + 60 * 60 * 1000);
                    d.setSeconds(0, 0);
                    const pad = (n: number) => String(n).padStart(2, "0");
                    p.setScheduledFor(
                      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
                    );
                  }
                }}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold ${
                  p.scheduledFor
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {tx("📅 Schedule")}
              </button>
            </div>
            {p.scheduledFor && (
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold text-muted-foreground">
                  {tx("Date & time")}
                </span>
                <input
                  type="datetime-local"
                  value={p.scheduledFor}
                  min={(() => {
                    const d = new Date();
                    const pad = (n: number) => String(n).padStart(2, "0");
                    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                  })()}
                  onChange={(e) => p.setScheduledFor(e.target.value)}
                  className="w-full rounded-md bg-input px-3 py-2 text-sm outline-none"
                />
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {tx("Followers will get notified and viewers can pre-bid before you go live.")}
                </p>
              </label>
            )}
            {p.scheduledFor && (
              <div className="space-y-2 rounded-lg bg-background/40 p-2">
                <span className="block text-[10px] font-bold text-muted-foreground">{tx("Repeat")}</span>
                <div className="grid grid-cols-4 gap-1">
                  {(["none", "daily", "weekly", "monthly"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => p.setRecurrence(r)}
                      className={`rounded-md px-2 py-1.5 text-[11px] font-bold capitalize ${
                        p.recurrence === r
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {r === "none" ? "Once" : r}
                    </button>
                  ))}
                </div>
                {p.recurrence !== "none" && (
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold text-muted-foreground">
                      {tx("Repeat until (optional)")}
                    </span>
                    <input
                      type="date"
                      value={p.recurrenceUntil}
                      onChange={(e) => p.setRecurrenceUntil(e.target.value)}
                      className="w-full rounded-md bg-input px-3 py-2 text-sm outline-none"
                    />
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {tx("Next show is auto-created when this one goes live. Sold cards are removed from the next Pre-B automatically.")}
                    </p>
                  </label>
                )}
              </div>
            )}
          </div>

          {p.useObs && (
            <ObsEvidenceNotice id="obs-evidence-ack-start" acknowledged={p.obsEvidenceAck} onAcknowledge={p.setObsEvidenceAck} />
          )}
          <button
            data-tour="start-stream"
            onClick={() => p.startLive()}
            disabled={p.useObs && !p.obsEvidenceAck}
            className={`min-h-14 w-full rounded-2xl text-base font-extrabold disabled:opacity-50 ${
              p.scheduledFor
                ? "bg-primary text-primary-foreground"
                : "bg-live text-live-foreground"
            }`}
          >
            {tx(p.scheduledFor ? "📅 Schedule Live" : "🔴 Start Live Stream")}
          </button>
        </section>
      )}

      {/* Nav buttons */}
      <div className={`${oneScreen ? "hidden" : "flex"} gap-2`}>
        {p.step > 1 && (
          <button
            type="button"
            onClick={() => p.setStep(p.step - 1)}
            className="flex min-h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-muted text-sm font-bold"
          >
            <ChevronLeft className="h-4 w-4" /> {tx("Back")}
          </button>
        )}
        {p.step < total && (
          <button
            type="button"
            disabled={!canNext}
            onClick={() => p.setStep(p.step + 1)}
            className="min-h-12 flex-[2] rounded-xl bg-primary text-base font-bold text-primary-foreground disabled:opacity-40"
          >
            {tx("Continue → Step")} {p.step + 1}: {tx(stepLabels[p.step] ?? "")}
          </button>
        )}
      </div>
    </div>
  );
}

function MethodCard({
  active,
  icon,
  title,
  hint,
  badge,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  title: string;
  hint: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-start gap-3 rounded-xl border p-4 text-left ${active ? "border-primary bg-primary/10" : "border-border bg-muted/30"}`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${active ? "bg-primary text-primary-foreground" : "bg-muted"}`}
      >
        {icon}
      </span>
      <span className="flex-1">
        <span className="flex items-center gap-2">
          <span className="text-sm font-bold">{title}</span>
          {badge && (
            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold text-emerald-500">
              {badge}
            </span>
          )}
        </span>
        <span className="block text-[11px] text-muted-foreground">{hint}</span>
      </span>
      {active && <Check className="h-4 w-4 text-primary" />}
    </button>
  );
}

function PresetCard({
  active,
  icon,
  label,
  hint,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left ${active ? "border-primary bg-primary/10" : "border-border bg-muted/30"}`}
    >
      <span className="flex items-center gap-1.5 text-sm font-bold">
        {icon} {tx(label)}
      </span>
      <span className="text-[10px] text-muted-foreground">{hint}</span>
    </button>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-1 text-[12px] font-bold">{label}</p>
      {hint && <p className="mb-2 text-[11px] text-muted-foreground">{hint}</p>}
      {children}
    </div>
  );
}
