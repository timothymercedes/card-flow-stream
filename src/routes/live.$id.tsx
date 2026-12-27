import { HostSetupSurface, MobileHostAuctionDock } from "@/components/live/MobileHostAuctionDock";
import { needsCreatorHandoff } from "@/lib/koRules";
import { EarlyMemberMark } from "@/components/EarlyMemberMark";
import { liveChatRole, moderatorWarningText } from "@/lib/liveModerators";
import { liveActionDone, liveRestriction, REMOVED_BODY, REMOVED_TITLE, type LiveAction } from "@/lib/liveRemoval";
import { recordLiveAction } from "@/lib/liveModeration";
import { ringLiveDoorbell, useLiveDoorbell } from "@/lib/liveDoorbell";
import { broadcastElsewhereFrom, broadcastsFromThisDevice, companionDecision, rememberBroadcastDevice } from "@/lib/liveCompanion";
import { liveEstimatedTotalCents } from "@/lib/liveEstimate";
import { ActivityDot } from "@/components/ActivityDot";
import { AuctionHype } from "@/components/AuctionHype";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { MatureRoomGate } from "@/components/MatureRoomGate";
import { FlexSoundboard, FlexVaultSpotlightPicker } from "@/components/FlexLoungeTools";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from 'react-dom';
import { endLiveSession } from '@/lib/liveTermination.functions';
import { getShowSummary } from '@/lib/liveShowSummary.functions';
import { ShowSummaryCard } from '@/components/ShowSummaryCard';
import { FlexSummaryCard } from '@/components/flex/FlexSummaryCard';
import { FlexHostToolbar } from '@/components/flex/FlexHostToolbar';
import { Button } from '@/components/ui/button';
import { playbackHasFrames, type PlaybackState } from '@/lib/playbackState';
import { canAutoPublishBrowser, canRunAuction, ingestConnectedFields } from '@/lib/liveIngest';
import { purchaseLiveAuctionNow } from '@/lib/liveAuction';
import { PUBLIC_LIVE_STREAM_COLUMNS, PRIVATE_STREAM_CREDENTIAL_COLUMNS, mergePublicStreamUpdate, readOwnerStreamCredentials } from '@/lib/liveStreamAccess';
import { disableProvisionedInput, invokeProvisionedInput, privateCredentialRow, publicPlaybackFields } from '@/lib/liveProvisioning';
import { backendInvoke } from '@/lib/backendInvoke';
import { notifyGoingLive } from '@/lib/push.functions';
import { activateOwnObsStream } from '@/lib/obsHub.functions';
import { OBS_SWITCH_BLOCKER } from '@/lib/obsLifecycle';
import { latestChatRequest, readAuthorizedModChat, readAuthorizedAudienceChat } from '@/lib/streamChatAccess';
import { supabase } from "@/integrations/supabase/client";
import { recordPolicyAcceptance } from "@/lib/policy.functions";
import { FinalSaleNotice } from "@/components/FinalSaleNotice";
import { useAuth } from "@/hooks/useAuth";
import { useLiveChatNote } from "@/hooks/useLiveChatNote";
import { LiveNoteBanner, LiveNoteComposer } from "@/components/live/LiveChatNote";
import { KoRequestDialog } from "@/components/live/KoRequestDialog";
import { useKoAcceptPreference } from "@/hooks/useKoAcceptPreference";
import { useKoIncomingRequests } from "@/hooks/useKoIncomingRequests";
import { koAcceptForShow } from "@/lib/koRules";
import { liveNoticeMember } from "@/lib/liveNoticePreference";
import { UserAvatar } from "@/components/UserAvatar";
import { LiveUserCard } from "@/components/live/LiveUserCard";
import { MENTION_GROUP_LABEL, applyMention, mentionQuery, rankMentions, type MentionPerson } from "@/lib/liveMentions";
import { useAuthGate } from "@/hooks/useAuthGate";
import { useRequireCardOnFile } from "@/hooks/useRequireCardOnFile";
import {
  Radio,
  Send,
  Sparkles,
  Music2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  X,
  Camera,
  Monitor,
  Square,
  SplitSquareHorizontal,
  Grid2X2,
  Timer,
  Settings,
  Play,
  Trophy,
  Pin,
  PinOff,
  Share2,
  Megaphone,
  Copy,
  Shield,
  ShieldPlus,
  Trash2,
  Zap,
  Users,
  Dice5,
  Globe,
  VolumeX,
  Volume2,
  Headphones,
  Ban,
  Clock as ClockIcon,
  RotateCw,
  RefreshCw,
  Plus,
  Loader2,
  Lock,
  Shuffle,
  Unlock,
  Check,
  Gift,
  Layout,
  Move,
  PanelRightClose,
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
} from "lucide-react";
import { toast } from "sonner";
import { linkPhotos, vaultPhotoUploader } from "@/lib/vaultPhoto";
import { confirmOffPlatform } from "@/lib/offPlatformGuard";
import { CardScanner } from "@/components/CardScanner";
import { CardSpotlight } from "@/components/CardSpotlight";
import { type HlsVideoMetrics } from "@/components/HlsPlayer";
import { LivePlayer } from "@/components/LivePlayer";
import { LiveVideoSlot } from "@/components/live/LiveSessionHost";
import { liveSession } from "@/lib/liveSession";
import { checkBroadcastReady } from "@/lib/broadcastReady.functions";
import { launchQueuedAuction, reserveReadyAuctionStart } from "@/lib/liveAuctionStart";
import { cameraAt, cameraTiles, clampZoom, contentRect, fillTransform, focusTransform, mainArea, needsCameraSafeFill, pointInPicture, publicCameraName, sanitizeView, stageRects, zoomTransform, SELLER_VIEW, type ViewerView } from "@/lib/liveCameraView";
import { Maximize2 as IconFull, Minimize2 as IconExitFull, LayoutGrid as IconAllCameras, PictureInPicture2 as IconPip, PictureInPicture as IconPopOut, ChevronDown as IconCollapse } from "lucide-react";
import { broadcastReport, shouldSendReport, type BroadcastInput, type BroadcastReport } from "@/lib/broadcastHealth";
import { useCurrency, SUPPORTED_CURRENCIES, type Currency } from "@/lib/currency";
import { envelopeAllowed } from "@/lib/smartShipping";
import { classifyShipItem } from "@/lib/shippingRules";
import { HIDE_ACTIVITY_KEY, activityLine, newActivityState, stepActivity, type ActivityNotice } from "@/lib/liveActivity";
import { flexVideoInsets, audienceHeightLimit, chatStripHeight, defaultChatMode, isChatMode, roomDevice, sideWidth, stackedRoom, videoInsets, SIDE_MAX, SIDE_MIN, type ChatMode } from "@/lib/liveRoomLayout";
import { liveShippingCents } from "@/lib/liveEstimate";
import { BuyerViewPanel, SecondCamera } from "@/components/live/BuyerCameraView";
import { CameraManager } from "@/components/live/CameraManager";
import { BroadcastMeasurements } from "@/components/live/BroadcastMeasurements";
import { allFeedsDown, broadcastBlockReason, cameraRows } from "@/lib/liveCameraManager";
import { openCameraWithOptionalMic } from "@/lib/cameraOpen";
import { hasLiveVideoTrack } from "@/lib/studioSources";
import { LivePackagePicker, type LivePackagePick } from "@/components/live/LivePackagePicker";
import {
  SHIPPING_PRESETS,
  presetCapacityLabel,
  presetEstimatedPriceUsd,
  type ShippingPresetKey,
} from "@/lib/shippingPresets";
import { estimateShippingAndImportFees } from "@/lib/shippingEstimate";
import { SpinWheel, type WheelSlot } from "@/components/SpinWheel";
import { callDatabaseStep, databaseStepMessage, isMissingDatabaseStep } from "@/lib/databaseStep";
import { LiveGiveaway } from "@/components/LiveGiveaway";
import { ViewerGiveawayJoin } from "@/components/ViewerGiveawayJoin";
import { HostPaymentLog, logPaymentEvent } from "@/components/HostPaymentLog";
import { memberErrorText, tx } from "@/lib/phase2Text";
import { FixPaymentModal } from "@/components/FixPaymentModal";
import { HostSoundStatus } from "@/components/live/HostSoundStatus";
import { unnamedItemTitle } from "@/lib/paymentRecovery";
import { LiveSmartCheckoutBuyer, LiveSmartCheckoutHost, useLiveSmartCheckout } from "@/components/LiveSmartCheckout";
import { UserActionsMenu } from "@/components/UserActionsMenu";
import { TipCheckout } from "@/components/TipCheckout";
import { PromoteCheckout } from "@/components/PromoteCheckout";
import { PromotionCountdown } from "@/components/PromotionCountdown";
import { PromoCountdown } from "@/components/PromoCountdown";
import { AnimatedViewerCount } from "@/components/AnimatedViewerCount";
import { SoldBanner } from "@/components/SoldBanner";
import { HypeBurst } from "@/components/HypeBurst";
import { ComboBadge } from "@/components/ComboBadge";
import { SupporterLeaderboard } from "@/components/SupporterLeaderboard";
import { bumpCombo } from "@/lib/combo";
import { TopSupporterBadge } from "@/components/TopSupporterBadge";
import { AuctionQueuePanel } from "@/components/AuctionQueuePanel";
import { PreBidPanel } from "@/components/PreBidPanel";
import { mergeLiveTeamMessages } from "@/lib/liveTeamMessages";
import { LiveSellerDashboard } from "@/components/LiveSellerDashboard";
import { PinnedAuctionCard } from "@/components/PinnedAuctionCard";
import { playSfx } from "@/lib/sfx";

import { Confetti } from "@/components/Confetti";
import { useStreamPresence } from "@/hooks/useStreamPresence";
import { ReportDialog } from "@/components/ReportDialog";
import { LiveChatTools, LiveCommentExtras, LiveComposerExtras, LivePinnedComment, useLiveChatExtras } from "@/components/live/LiveChatExtras";
import { GifMessage, GifPicker } from "@/components/messaging/GifPicker";
import { gifIdFromMessage, gifMessage } from "@/lib/gifs";
import { isMissingSchema } from "@/lib/messaging";
import { ShareLiveModal } from "@/components/ShareLiveModal";
import { Flag, Flame } from "lucide-react";
import { KOModal, type KODestination } from "@/components/KOModal";
import { KOViewerOverlay } from "@/components/KOViewerOverlay";
import { CollabPanel } from "@/components/CollabPanel";
import { ViewerListModal } from "@/components/ViewerListModal";
import { Users2, ChevronDown, Store, ShieldOff, MoreHorizontal } from "lucide-react";
import { useVoiceCommands } from "@/hooks/useVoiceCommands";
import { useSaleEvidenceCapture } from "@/hooks/useSaleEvidenceCapture";
import { shouldTakeAutoBackup } from "@/lib/saleEvidence";
import { SaleEvidenceHud } from "@/components/live/SaleEvidenceHud";
import { ObsEvidenceGate } from "@/components/live/ObsEvidenceNotice";
import { OBS_EVIDENCE_BLOCKED, OBS_EVIDENCE_SHORT, mayStartShow, obsEvidenceNoticeApplies, readObsEvidenceAck, saveObsEvidenceAck, tabStore } from "@/lib/obsEvidenceNotice";
import { useCloudflareCalls } from "@/hooks/useCloudflareCalls";
import { CoHostStage } from "@/components/CoHostStage";
import { useTour } from "@/components/MascotGuide";
import { FlexLiveControls } from "@/components/FlexLiveControls";
import { flexFilterCss } from "@/lib/flexFilters";
import { useLegalStatus } from "@/hooks/useLegalStatus";
import { useLivestreamSafety } from "@/hooks/useLivestreamSafety";
import { FloatingBox, type FloatingBoxRect } from "@/components/FloatingBox";
import { FreeformOverlay } from "@/components/FreeformOverlay";
import { useStudio, type StudioScene } from "@/hooks/useStudio";
import { takeStudioCameraStreams } from "@/lib/studioCameraHandoff";
import { sellerCameraName } from "@/lib/liveCompanion";
import { useIntlAck, IntlWarningBanner } from "@/components/InternationalShippingWarning";
import { InternationalBadge } from "@/components/InternationalBadge";
import { HostInactivityCheckModal } from "@/components/HostInactivityCheckModal";
import { LiveActivityFeed } from "@/components/LiveActivityFeed";
import { LiveMobileHostCard } from "@/components/LiveMobileHostCard";
import { LiveRemoteBridge } from "@/components/LiveCompanionCameras";
import type { RemoteCommand, RemoteState } from "@/lib/liveRemote";
import { useIsMobile } from "@/hooks/use-mobile";
import { useBreakWheel } from "@/hooks/useBreakWheel";
import { previewBuyerFee } from "@/lib/buyerFeePreview.functions";
import { useServerFn } from "@tanstack/react-start";
import { getMyLiveShippingSettings, saveMyLiveShippingSettings } from "@/lib/liveShippingSettings.functions";
import { liveShippingKey, normalizeLiveShipping } from "@/lib/liveShippingSettings";
import { listPublicUpcomingQueue } from "@/lib/publicUpcomingQueue";
import { authorizePrivateFlexPlayback } from '@/lib/privateFlexPlayback.functions';

/** localStorage when the browser allows it (private modes can refuse). */
function safeLocalStore(): Storage | null { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } }


export const Route = createFileRoute("/live/$id")({
  head: () => ({ meta: [
    { title: "Live Shows & Upcoming Auctions | PullBid Live" },
    { name: "description", content: "Watch PullBid Live shows and browse published upcoming auction items. Sign in to bid." },
    { property: "og:title", content: "Live Shows & Upcoming Auctions | PullBid Live" },
    { property: "og:description", content: "Watch live sellers and browse upcoming auctions on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: LiveDetail,
});

function fmtRemaining(ms: number) {
  if (ms <= 0) return "00:00";
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const ss = (s % 60).toString().padStart(2, "0");
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = (m % 60).toString().padStart(2, "0");
    return `${h}:${mm}:${ss}`;
  }
  return `${m.toString().padStart(2, "0")}:${ss}`;
}

function isMissingStreamKeySchemaError(message?: string | null) {
  return !!message && /cf_stream_key|record\s+"new"/i.test(message);
}

function RemoteStreamVideo({
  stream,
  muted,
  className = "h-full w-full object-contain",
  style,
  onPlaybackState,
}: {
  stream: MediaStream;
  muted: boolean;
  className?: string;
  style?: React.CSSProperties | undefined;
  onPlaybackState?: (state: PlaybackState) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    setPlaying(false);
    onPlaybackState?.('connecting');
    const update = () => { const ready = playbackHasFrames(video); setPlaying(ready); onPlaybackState?.(ready ? 'live' : 'connecting'); };
    video.addEventListener('timeupdate', update);
    video.addEventListener('waiting', update);
    video.srcObject = stream;
    video.play().catch(() => {});
    return () => {
      video.removeEventListener('timeupdate', update);
      video.removeEventListener('waiting', update);
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [stream, onPlaybackState]);
  return <div className="relative h-full w-full"><video ref={ref} playsInline autoPlay muted={muted} className={className} style={style} />{!playing && <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-background/90 text-foreground"><Loader2 className="animate-spin" /> Connecting</div>}</div>;
}

function LiveDetail() {
  const { id } = Route.useParams();
  const notifyActivity = useServerFn(notifyActivityFn);
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const activeViewer = useRef(user?.id);
  activeViewer.current = user?.id;
  const { needsAcceptance } = useLegalStatus();
  const { triggerOnce } = useTour();
  const [stream, setStream] = useState<any>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('connecting');
  // Mascot tour: pick the right guide for the viewer's role + stream type.
  // Audience gating in MascotGuide is the safety net; we still avoid mismatched
  // calls so hosts never see buyer hints (and vice versa).
  useEffect(() => {
    if (!stream) return;
    const isHost = !!(user && stream.seller_id === user.id);
    const isFlex = stream.mode === "show_off";
    if (isHost) {
      if (isFlex) triggerOnce("seller-first-stream");
      else if (stream.cf_rtmps_url || stream.cf_stream_key) triggerOnce("obs-connect");
    } else {
      if (isFlex) triggerOnce("flex-live-screen");
      else triggerOnce("auction-live-screen");
    }
  }, [stream, user, triggerOnce]);
  const [sellerUsername, setSellerUsername] = useState<string>("");
  const [allStreams, setAllStreams] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const chatExtras = useLiveChatExtras(id, user?.id);
  const liveNotes = useLiveChatNote(id, user?.id);
  const audienceRequests = useRef(latestChatRequest());
  const refreshAudienceChat = useRef<() => Promise<any[]>>(async () => []);
  const [roomSyncOk, setRoomSyncOk] = useState(false);
  const [input, setInput] = useState("");
  const [chatAudience, setChatAudience] = useState<"public" | "mods_only" | "host_mods">("public");
  const [chatMode, setChatMode] = useState<ChatMode>("expanded");
  const showChat = chatMode !== "hidden";
  const chatBig = chatMode === "expanded";
  const [hideModsChat, setHideModsChat] = useState<boolean>(() => {
    try { return typeof window !== "undefined" && localStorage.getItem(`pb-hide-mod-chat-${id}`) === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(`pb-hide-mod-chat-${id}`, hideModsChat ? "1" : "0"); } catch {}
  }, [hideModsChat, id]);
  const [hostFocus, setHostFocus] = useState(false);
  const [mobileItemSetup, setMobileItemSetup] = useState(false);
  // The Companion Mode explanation is shown once, then stays as a small label the host can tap to read again.
  const [companionNoteOpen, setCompanionNoteOpen] = useState(true);
  const [companionCamerasOpen, setCompanionCamerasOpen] = useState(false);
  const [flexImmersive, setFlexImmersive] = useState(false);
  const [flexVaultOpen, setFlexVaultOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [liveScanBusy, setLiveScanBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [holdAdd, setHoldAdd] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [extraOpen, setExtraOpen] = useState(false);
  const [koOpen, setKoOpen] = useState(false);
  const [koRequestOpen, setKoRequestOpen] = useState(false);
  const [koEnrichedDests, setKoEnrichedDests] = useState<any[]>([]);
  const [pinned, setPinned] = useState(true);
  const [hiddenSysIds, setHiddenSysIds] = useState<Set<string>>(new Set());
  const snapshotRef = useRef(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagResults, setTagResults] = useState<any[]>([]);
  // People this member follows, read once the first time they type "@" in a show.
  const [followingForTags, setFollowingForTags] = useState<MentionPerson[]>([]);
  const followingForTagsAsked = useRef<string | null>(null);
  function loadFollowingForTags() {
    if (!user || followingForTagsAsked.current === user.id) return;
    followingForTagsAsked.current = user.id;
    void (async () => {
      const { data: rows, error } = await supabase.from("follows").select("followee_id").eq("follower_id", user.id).order("created_at", { ascending: false }).limit(200);
      const ids = (rows ?? []).map((r) => r.followee_id);
      if (error || ids.length === 0) { if (error) followingForTagsAsked.current = null; return; }
      const { data: people } = await supabase.rpc("public_profiles_by_ids", { _ids: ids });
      setFollowingForTags((people ?? []).map((p) => ({ id: p.id, username: p.username, avatar_url: p.avatar_url })));
    })();
  }
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUsers, setShareUsers] = useState<any[]>([]);
  const [shareQuery, setShareQuery] = useState("");
  const [shoutoutOpen, setShoutoutOpen] = useState(false);
  const [shoutoutMsg, setShoutoutMsg] = useState("");
  const [shoutoutAmt, setShoutoutAmt] = useState(5);
  const [shoutouts, setShoutouts] = useState<any[]>([]);
  const [mySpent, setMySpent] = useState(0);
  const [tipOpen, setTipOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoOverlay, setPromoOverlay] = useState<{
    id: string;
    username: string;
    amount: number;
    message?: string;
  } | null>(null);
  const [tipOverlay, setTipOverlay] = useState<{
    id: string;
    username: string;
    amount: number;
    message?: string;
  } | null>(null);
  const [shoutoutOverlay, setShoutoutOverlay] = useState<{
    id: string;
    username: string;
    amount: number;
    message?: string;
  } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const endedRef = useRef(false);
  // Prevents double-submit when users rapidly double-tap a bid button on mobile.
  // Cleared in placeBidAmount's finally block.
  const bidInFlightRef = useRef(false);
  const auctionStartLockRef = useRef(false);
  const auctionFinalizingRef = useRef(false);
  const [auctionStartBusy, setAuctionStartBusy] = useState(false);
  const [auctionFinalizing, setAuctionFinalizing] = useState(false);
  const spotlightChanRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsVideoRef = useRef<HTMLVideoElement>(null);
  const camStream = useRef<MediaStream | null>(null);
  const [legacyHostStream, setLegacyHostStream] = useState<MediaStream | null>(null);

  const stopLegacyCameraPreview = useCallback(() => {
    const legacyStream = camStream.current;
    legacyStream?.getTracks().forEach((t) => t.stop());
    camStream.current = null;
    setLegacyHostStream(null);
    if (legacyStream && videoRef.current && videoRef.current.srcObject === legacyStream) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute("src");
      videoRef.current.load();
    }
  }, []);

  // Tap-to-unmute for viewers (browsers block autoplay with sound)
  // Coming back from the floating window keeps the sound the buyer already switched on.
  const [audioUnmuted, setAudioUnmuted] = useState(() => liveSession.get().session?.streamId === id && !liveSession.get().muted);
  const checkBroadcastReadyFn = useServerFn(checkBroadcastReady);
  // Audio-Only: this buyer listens without loading the picture. It is their own view only; nothing about the
  // broadcast, other viewers, bids or the auction changes, and the switch back is always offered.
  const [audioOnly, setAudioOnly] = useState(() => liveSession.get().session?.streamId === id && liveSession.get().audioOnly);
  // Another show (swiping) always starts with video; the same show keeps the choice made in the floating window.
  useEffect(() => { setAudioOnly(liveSession.get().session?.streamId === id && liveSession.get().audioOnly); }, [id]);
  const changeAudioOnly = useCallback((on: boolean, reason?: 'unavailable') => {
    setAudioOnly(on);
    if (on) setAudioUnmuted(true);
    if (reason === 'unavailable') toast.message("Audio-Only is not available for this show right now. Video continues as normal.");
  }, []);
  const onLiveStatus = useCallback((_status: unknown, source: any) => setLiveSource(source), []);

  // Mods, mod-chat, announcements, AI hype overlay
  const [mods, setMods] = useState<any[]>([]);
  const [modChat, setModChat] = useState<any[]>([]);
  const [staffAccess, setStaffAccess] = useState<{ streamId: string; userId: string; allowed: boolean } | null>(null);
  const chatRequests = useRef(latestChatRequest());
  const refreshModChat = useRef<() => void>(() => {});
  const [showCollabPanel, setShowCollabPanel] = useState(false);
  const [showViewerList, setShowViewerList] = useState(false);
  const [showViewerPreview, setShowViewerPreview] = useState(true);
  const loadBox = (key: string, fallback: FloatingBoxRect): FloatingBoxRect => {
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p?.x === "number" && typeof p?.y === "number") {
          return { x: p.x, y: p.y, w: p.w ?? fallback.w, h: p.h ?? fallback.h };
        }
      }
    } catch {
      /* ignore */
    }
    return fallback;
  };
  const [paymentButtonBox, setPaymentButtonBox] = useState<FloatingBoxRect>(() =>
    loadBox("live.paymentBtnBox", {
      x: 12,
      y: typeof window === "undefined" ? 520 : Math.max(200, window.innerHeight - 180),
      w: 104,
      h: 32,
    }),
  );
  useEffect(() => {
    try {
      window.localStorage.setItem("live.paymentBtnBox", JSON.stringify(paymentButtonBox));
    } catch {
      /* ignore */
    }
  }, [paymentButtonBox]);
  const [viewerPreviewBox, setViewerPreviewBox] = useState<FloatingBoxRect>(() => ({
    x: typeof window === "undefined" ? 280 : Math.max(4, window.innerWidth - 236),
    y: 64,
    w: 224,
    h: 0,
  }));
  const [obsDisplayMode, setObsDisplayMode] = useState<"auto" | "fit" | "vertical" | "horizontal">(
    "auto",
  );
  const [obsMetrics, setObsMetrics] = useState<HlsVideoMetrics | null>(null);
  const [liveSource, setLiveSource] = useState<"webrtc" | "hls" | null>(null);
  const [cameraFit, setCameraFit] = useState<"fit" | "fill">(() => {
    if (typeof window === "undefined") return "fit";
    return (localStorage.getItem("live-camera-fit") as "fit" | "fill") || "fit";
  });
  useEffect(() => {
    try {
      localStorage.setItem("live-camera-fit", cameraFit);
    } catch {}
  }, [cameraFit]);
  const [switchingToBrowserCam, setSwitchingToBrowserCam] = useState(false);
  const [showHostCameraEditor, setShowHostCameraEditor] = useState(false);
  const [hostCameraPanelCollapsed, setHostCameraPanelCollapsed] = useState(false);
  const [showCohostCameraPanel, setShowCohostCameraPanel] = useState(false);
  const [showPaymentLog, setShowPaymentLog] = useState(false);
  const [annOpen, setAnnOpen] = useState(false);
  const [hypeCard, setHypeCard] = useState<{
    id: string;
    name: string;
    category: string;
    set_guess: string;
    rarity_vibe: string;
    image: string;
    hype_lines: string[];
  } | null>(null);

  // 🆕 Anti-snipe banner
  const [snipeFlash, setSnipeFlash] = useState(false);
  // 🆕 Snipe / buy-now-during-live
  const [snipePriceInput, setSnipePriceInput] = useState("");
  const [snipeOpen, setSnipeOpen] = useState(false);
  // 🆕 Chat moderation actions
  const [chatActions, setChatActions] = useState<any[]>([]);
  const [chatActionMenu, setChatActionMenu] = useState<{ userId?: string | null; username: string } | null>(
    null,
  );
  // 🆕 Mystery break (numbered slots 1..N)
  const [breakSlots, setBreakSlots] = useState<any[]>([]);
  const [showBreakPanel, setShowBreakPanel] = useState(false);
  // Viewer-side break drawer (controlled separately from host editor)
  const [showViewerBreak, setShowViewerBreak] = useState(false);
  const [selectedBreakSlots, setSelectedBreakSlots] = useState<number[]>([]);
  const [claimingBreakSlots, setClaimingBreakSlots] = useState(false);
  const [selectionDeadline, setSelectionDeadline] = useState<number | null>(null);
  const [selectionCountdown, setSelectionCountdown] = useState<number>(0);
  const [breakSlotCount, setBreakSlotCount] = useState("20"); // 1..50
  const [breakPrice, setBreakPrice] = useState("10");
  const [breakPrefix, setBreakPrefix] = useState(""); // optional label e.g. "Box"
  const [drawAnim, setDrawAnim] = useState(false);
  // 🆕 Per-slot character/team labels (host edits before opening claims)
  const [breakCharacters, setBreakCharacters] = useState<string[]>(
    Array.from({ length: 20 }, (_, i) => `Character ${i + 1}`),
  );
  // 🆕 Voice trigger phrase
  const [voiceListening, setVoiceListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  // 🆕 Per-card voice triggers from auction queue (host says phrase → that card auto-starts)
  const [queueVoiceItems, setQueueVoiceItems] = useState<Array<{
    id: string;
    title: string;
    starting_bid: number;
    duration_seconds: number;
    snipe_price: number | null;
    voice_trigger: string;
    trigger_word: string | null;
    image_url: string | null;
    description: string | null;
    prebid_enabled: boolean;
    sale_type: string | null;
  }>>([]);

  // 🆕 Giveaway
  const [showGiveaway, setShowGiveaway] = useState(false);
  const [giveawayComposer, setGiveawayComposer] = useState(false);
  // Track latest giveaway so we can live-tick its announcement and auto-hide it once a winner is decided.
  const [activeGiveaway, setActiveGiveaway] = useState<any>(null);
  const giveawayStatus = activeGiveaway?.status ?? null;
  // Per-viewer dismissed announcements (ids the viewer tapped X on)
  const [dismissedAnnouncementIds, setDismissedAnnouncementIds] = useState<Set<string>>(new Set());
  const [isFollowingHost, setIsFollowingHost] = useState(false);
  const [isPastBuyer, setIsPastBuyer] = useState(false);
  // 🆕 Currency display preference (per-viewer)
  const [viewerCurrency, setViewerCurrency] = useState<Currency>("USD");
  // 🆕 Live presence — viewer count + "joined the live" announcements
  const [viewerCount, setViewerCount] = useState(0);
  // 🆕 Live polish: bid-hype trigger + auto-sold banner state
  const [hypeTick, setHypeTick] = useState<number>(0);
  const [comboCount, setComboCount] = useState<number | null>(null);
  const [soldBanner, setSoldBannerRaw] = useState<{
    key: number;
    item: string;
    user: string;
    amount: number;
  } | null>(null);
  // Dedupe SOLD banner: host triggers it locally AND the "🏆" system chat echo
  // would re-trigger it via the realtime subscription. Suppress duplicates with
  // the same (item,user,amount) signature within 8 seconds.
  const soldBannerSigRef = useRef<{ sig: string; at: number } | null>(null);
  const setSoldBanner = useCallback(
    (next: { key: number; item: string; user: string; amount: number } | null) => {
      if (next) {
        const sig = `${next.item}::${next.user}::${next.amount}`;
        const last = soldBannerSigRef.current;
        if (last && last.sig === sig && Date.now() - last.at < 8000) return;
        soldBannerSigRef.current = { sig, at: Date.now() };
      } else {
        soldBannerSigRef.current = null;
      }
      setSoldBannerRaw(next);
    },
    [],
  );
  const [queueOpen, setQueueOpen] = useState(false);
  const [prebidOpen, setPrebidOpen] = useState(false);
  const [prebidCount, setPrebidCount] = useState(0);

  // 🆕 Pre-B count: tracks queued items so viewers see a "Pre-B Available" badge
  useEffect(() => {
    if (!id) return;
    let alive = true;
    async function refresh() {
      if (!user) {
        try {
          const rows = await listPublicUpcomingQueue(id);
          if (alive) setPrebidCount(rows.length);
        } catch { if (alive) setPrebidCount(0); }
        return;
      }
      const { count } = await supabase
        .from("auction_queue" as any)
        .select("id", { count: "exact", head: true })
        .eq("stream_id", id)
        .eq("status", "queued");
      if (alive) setPrebidCount(count || 0);
    }
    refresh();
    const poll = !user ? setInterval(refresh, 10000) : undefined;
    const ch = supabase
      .channel(`prebid-count-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "auction_queue", filter: `stream_id=eq.${id}` },
        refresh,
      )
      .subscribe();
    return () => {
      alive = false;
      clearInterval(poll);
      supabase.removeChannel(ch);
    };
  }, [id, user?.id]);

  // 🆕 Host pre-B notifications — toast when a viewer places a pre-bid, buys
  // now, or makes an offer on any of this stream's queued items.
  useEffect(() => {
    const sellerId = stream?.seller_id;
    if (!id || !user || !sellerId || user.id !== sellerId) return;
    const mountedAt = Date.now();
    const ch = supabase
      .channel(`host-prebid-notify-${id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "prebids" },
        async (payload: any) => {
          const row = payload.new;
          const { data: q } = await supabase
            .from("auction_queue" as any)
            .select("title, stream_id")
            .eq("id", row.queue_item_id)
            .maybeSingle();
          if (!q || (q as any).stream_id !== id) return;
          if (Date.now() - mountedAt < 1500) return;
          toast.success(`💰 Pre-bid $${row.amount} on "${(q as any).title}"`, {
            description: `from @${row.bidder_username || "anon"}`,
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "queue_offers" },
        async (payload: any) => {
          const row = payload.new;
          const { data: q } = await supabase
            .from("auction_queue" as any)
            .select("title, stream_id")
            .eq("id", row.queue_item_id)
            .maybeSingle();
          if (!q || (q as any).stream_id !== id) return;
          if (Date.now() - mountedAt < 1500) return;
          toast.message(`🤝 Offer $${row.amount} on "${(q as any).title}"`, {
            description: `from @${row.buyer_username || "anon"} — review in Pre-B`,
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "auction_queue", filter: `stream_id=eq.${id}` },
        (payload: any) => {
          const before = payload.old,
            after = payload.new;
          if (!before?.sold_to && after?.sold_to) {
            toast.success(`🛒 Buy Now: "${after.title}" sold!`);
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, user?.id, stream?.seller_id]);

  const { fmt: fmtMoney } = useCurrency(viewerCurrency);

  // 🆕 Spin Wheel state
  const [wheel, setWheel] = useState<any>(null);
  const [wheelSlots, setWheelSlots] = useState<WheelSlot[]>([]);
  const [showWheelOverlay, setShowWheelOverlay] = useState(false);
  const [showWheelEditor, setShowWheelEditor] = useState(false);
  const [wheelWinnerPopup, setWheelWinnerPopup] = useState<{ slot: string; winner: string } | null>(
    null,
  );
  const [draftSlotLabel, setDraftSlotLabel] = useState("");
  const [draftSlotWeight, setDraftSlotWeight] = useState("1");
  const wheelLandedRef = useRef<string | null>(null);

  const isStaff = !!user && staffAccess?.streamId === id && staffAccess.userId === user.id && staffAccess.allowed;
  const isMod = isStaff && stream?.seller_id !== user?.id;

  const isSeller = !!user && stream && user.id === stream.seller_id;
  const breakReveal = useBreakWheel(id, user?.id, !!isSeller, stream?.break_wheel_started_at ?? null, !!stream?.break_wheel_spinning);
  const reloadMods = useRef<() => void>(() => {});
  const isStaffRef = useRef(false);
  useEffect(() => { isStaffRef.current = isStaff; }, [isStaff]);
  // Who moderates this show, for the MOD badge on messages. Buyers are not sent live updates about the team, so the
  // list is read again when this account's own access changes and every 30 seconds.
  useEffect(() => {
    if (!user?.id || !id) return;
    let cancelled = false;
    const load = () => { (supabase.rpc as any)("list_stream_moderators", { _stream_id: id }).then(({ data, error }: any) => { if (!cancelled && !error) setMods(data || []); }); };
    load();
    reloadMods.current = load;
    const timer = window.setInterval(load, 15000);
    return () => { cancelled = true; reloadMods.current = () => {}; window.clearInterval(timer); };
  }, [user?.id, id, isStaff]);
  // Removals and team changes: the host's or a moderator's device rings, and every device re-reads the real
  // records at once (buyers are not sent live updates about either). Badges, tools and the removed screen follow.
  const reloadActions = useRef<() => void>(() => {});
  useEffect(() => {
    let cancelled = false;
    reloadActions.current = () => {
      supabase.from("stream_chat_actions").select("*").eq("stream_id", id).order("created_at", { ascending: false })
        .then(({ data, error }) => { if (!cancelled && !error && data) setChatActions(data); });
    };
    // A backstop for a missed ring, so a removal can never be outrun by keeping the page open.
    const timer = window.setInterval(() => reloadActions.current(), 20000);
    return () => { cancelled = true; reloadActions.current = () => {}; window.clearInterval(timer); };
  }, [id]);
  const [removalTick, setRemovalTick] = useState(0);
  useLiveDoorbell(id, (kind) => {
    if (kind === "team") { reloadMods.current(); refreshModChat.current(); }
    if (kind === "removal") { reloadActions.current(); setRemovalTick((n) => n + 1); }
    if (kind === "photo") void refreshAudienceChat.current();
  });
  // The moment this account joins the show's team, the Private Team Chat itself is loaded (not only its button),
  // and a member promoted while watching is told. Leaving the team is handled by the access checks themselves.
  const teamAnswerRef = useRef<{ key: string; allowed: boolean } | null>(null);
  useEffect(() => {
    if (!user || !staffAccess || staffAccess.streamId !== id || staffAccess.userId !== user.id) { teamAnswerRef.current = null; return; }
    const key = `${id}:${user.id}`;
    const before = teamAnswerRef.current;
    teamAnswerRef.current = { key, allowed: staffAccess.allowed };
    if (!staffAccess.allowed || (before && before.key === key && before.allowed)) return;
    void refreshAudienceChat.current();
    if (before && before.key === key && !before.allowed && stream?.seller_id !== user.id) toast.success("You are now a moderator of this show. Private Team Chat is open to you.");
  }, [staffAccess, id, user?.id, stream?.seller_id]);
  // Settings form state (seller)
  const [editDesc, setEditDesc] = useState("");
  const [editStartPrice, setEditStartPrice] = useState("");
  const [editTimerSec, setEditTimerSec] = useState("30");
  const [editShipPrice, setEditShipPrice] = useState("");
  const [editShipMethod, setEditShipMethod] = useState("USPS Ground");
  // 🆕 Shipping preset + weight (oz/lbs) — drives method & price per Shippo guideline
  const [editShipPreset, setEditShipPreset] = useState<ShippingPresetKey>("bubble");
  // 🆕 Once the host manually picks a preset, stop auto-overriding it on every
  // re-render. The auto-suggest only runs while the host hasn't intervened.
  const shipPresetManualRef = useRef(false);
  const [editWeight, setEditWeight] = useState("4");
  const [editWeightUnit, setEditWeightUnit] = useState<"oz" | "lbs">("oz");
  // 🆕 Quantity (back-to-back identical auctions) + voice trigger
  const [editQuantity, setEditQuantity] = useState("1");
  const [editVoiceEnabled, setEditVoiceEnabled] = useState(false);
  const [editVoicePhrase, setEditVoicePhrase] = useState("next");
  // 🆕 Chat slow-mode (seconds between messages per viewer; 0 = off)
  const [editSlowMode, setEditSlowMode] = useState("0");
  const [editRevealMode, setEditRevealMode] = useState<"none" | "wheel" | "break">("none");
  // 🆕 Host quick-bar state — start a round in one tap without opening Settings
  const [quickItem, setQuickItem] = useState("");
  const [quickBuyNow, setQuickBuyNow] = useState("");
  const [lastQuick, setLastQuick] = useState<{
    item: string;
    start: string;
    timer: string;
    buyNow: string;
  } | null>(null);
  const lastChatTsRef = useRef<number>(0);
  const livePackageValueCents = Math.round(Math.max(Number(editStartPrice) || 0, Number(stream?.current_bid) || 0) * 100);
  const liveItemTitle = quickItem.trim() || stream?.current_item || "";
  const liveOnlyRawCards = !!liveItemTitle && classifyShipItem({ category: stream?.category, title: liveItemTitle }) === "single_card";
  const liveEnvelopeAllowed = envelopeAllowed({ valueCents: livePackageValueCents, onlyRawCards: liveOnlyRawCards });

  // Persistent Live shipping: the seller's saved shipping (or what carried over from their last show)
  // is applied when the room opens, and is never reset by a sale, by ending a show or by a new show.
  const loadLiveShipping = useServerFn(getMyLiveShippingSettings);
  const saveLiveShipping = useServerFn(saveMyLiveShippingSettings);
  const [liveShipReady, setLiveShipReady] = useState(false);
  const [liveShipTouched, setLiveShipTouched] = useState(0);
  const liveShipSavedKeyRef = useRef("");
  const streamIdForShipping = stream?.id as string | undefined;
  useEffect(() => {
    if (!isSeller || !streamIdForShipping) return;
    let active = true;
    setLiveShipReady(false);
    loadLiveShipping()
      .then((r) => {
        const s = r.settings;
        if (!active || !s) return;
        shipPresetManualRef.current = true; // the seller already chose: stop auto-switching per item
        setEditShipPreset(s.preset);
        setEditShipMethod(s.method);
        setEditShipPrice(String(s.priceCents / 100));
        setEditWeight(String(s.weightOz));
        setEditWeightUnit("oz");
        if (r.source === "saved") liveShipSavedKeyRef.current = liveShippingKey(s);
      })
      .catch(() => {})
      .finally(() => { if (active) setLiveShipReady(true); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSeller, streamIdForShipping]);

  // When the seller changes shipping on purpose, remember it for every later sale and show.
  useEffect(() => {
    if (!isSeller || !liveShipReady || !shipPresetManualRef.current || adoptingShipRef.current) return;
    const weightOz = editWeightUnit === "lbs" ? (Number(editWeight) || 0) * 16 : Number(editWeight) || 0;
    const s = normalizeLiveShipping({ preset: editShipPreset, method: editShipMethod, priceCents: Math.round((Number(editShipPrice) || 0) * 100), weightOz });
    if (!s || liveShippingKey(s) === liveShipSavedKeyRef.current) return;
    const t = setTimeout(() => {
      saveLiveShipping({ data: { ...s, applyToOpenShows: false } })
        .then((r) => { if (r.ok) liveShipSavedKeyRef.current = liveShippingKey(s); })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSeller, liveShipReady, liveShipTouched, editShipPreset, editShipMethod, editShipPrice, editWeight, editWeightUnit]);

  // Shipping changed for this open show from the Seller Hub (another tab or device): the room takes the new
  // shipping instead of writing its older copy back over it.
  const roomShipWriteRef = useRef<string | null>(null);
  const seenStreamShipRef = useRef<string | null>(null);
  const adoptingShipRef = useRef(false);
  useEffect(() => {
    if (!isSeller || !stream || !liveShipReady) return;
    const key = `${Number((stream as any).shipping_price || 0)}|${(stream as any).shipping_method || ""}`;
    const prev = seenStreamShipRef.current;
    seenStreamShipRef.current = key;
    if (prev === null || prev === key || key === roomShipWriteRef.current) return;
    if (key === `${Number(editShipPrice) || 0}|${editShipMethod || ""}`) return;
    adoptingShipRef.current = true;
    setEditShipPrice(String(Number((stream as any).shipping_price || 0)));
    setEditShipMethod((stream as any).shipping_method || "");
    loadLiveShipping()
      .then((r) => {
        const s = r.settings;
        if (!s || r.source !== "saved" || `${s.priceCents / 100}|${s.method}` !== key) return;
        shipPresetManualRef.current = true;
        setEditShipPreset(s.preset);
        setEditWeight(String(s.weightOz));
        setEditWeightUnit("oz");
        liveShipSavedKeyRef.current = liveShippingKey(s);
      })
      .catch(() => {})
      .finally(() => { adoptingShipRef.current = false; setLiveShipTouched((n) => n + 1); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(stream as any)?.shipping_price, (stream as any)?.shipping_method, isSeller, liveShipReady]);

  /** One tap on a package or saved profile: the show's shipping for the next sales. The price stays editable. */
  const applyLivePackage = (pick: LivePackagePick) => {
    shipPresetManualRef.current = true;
    setLiveShipTouched((n) => n + 1);
    setEditShipPreset(pick.legacy);
    setEditShipMethod(pick.method);
    setEditShipPrice((pick.priceCents / 100).toFixed(2));
  };

  // 🆕 Auto-persist host's shipping price/method to live_streams whenever the
  // preset or weight changes — so buyers/viewers see the updated price in
  // real time without waiting for the host to start the next auction.
  useEffect(() => {
    if (!isSeller || !stream || !liveShipReady) return;
    const price = Number(editShipPrice) || 0;
    const method = editShipMethod || "";
    if (
      price === Number((stream as any).shipping_price || 0) &&
      method === ((stream as any).shipping_method || "")
    ) return;
    const t = setTimeout(() => {
      roomShipWriteRef.current = `${price}|${method}`;
      supabase
        .from("live_streams")
        .update({ shipping_price: price, shipping_method: method })
        .eq("id", id);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editShipPrice, editShipMethod, isSeller, id, liveShipReady, (stream as any)?.shipping_price, (stream as any)?.shipping_method]);


  useEffect(() => {
    supabase
      .from("live_streams")
      .select(PUBLIC_LIVE_STREAM_COLUMNS as '*')
      .eq("status", "live")
      .order("created_at", { ascending: false })
      .then(({ data }) => setAllStreams(data || []));
  }, [id]);

  useEffect(() => {
    let active = true;
    // Session changes discard the old owner's publishing material immediately.
    setStream(null);
    supabase
      .from("live_streams")
      .select(PUBLIC_LIVE_STREAM_COLUMNS as '*')
      .eq("id", id)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) toast.error('Stream metadata could not be loaded.');
        // Secret ingest credentials are merged only for the verified owner.
        if (data && user && data.seller_id === user.id) {
          const result = await readOwnerStreamCredentials(user.id, data.seller_id, async () => await supabase
            .from("live_stream_credentials" as any)
            .select(PRIVATE_STREAM_CREDENTIAL_COLUMNS)
            .eq("stream_id", id)
            .maybeSingle(), () => active);
          if (!active) return;
          if (result?.error) toast.error('Private broadcast credentials could not be loaded.');
          if (result?.data && !result.error) Object.assign(data, result.data);
        }
        setStream(data);
        if (data) {
          setEditDesc(data.item_description || "");
          setEditStartPrice(String(data.starting_bid || 1));
          setEditShipPrice(String(data.shipping_price || 0));
          setEditShipMethod(data.shipping_method || "USPS Ground");
          setEditTimerSec(String(data.default_timer_sec || 30));
          setEditQuantity(String(data.quick_start_quantity || 1));
          setEditVoiceEnabled(!!data.voice_trigger_enabled);
          setEditVoicePhrase(data.voice_trigger_phrase || "next");
          setEditSlowMode(String((data as any).chat_slow_mode_sec ?? 0));
          setEditRevealMode(((data as any).auction_reveal_mode as any) || "none");
          if (data.break_slot_count) setBreakSlotCount(String(data.break_slot_count));
          if ((data as any).break_slot_price) setBreakPrice(String((data as any).break_slot_price));
          if (data.break_slot_prefix) setBreakPrefix(data.break_slot_prefix);
          if (Array.isArray(data.break_characters) && data.break_characters.length) {
            setBreakCharacters(data.break_characters as string[]);
          }
          const { data: spRows } = await (supabase.rpc as any)("public_profiles_by_ids", {
            _ids: [data.seller_id],
          });
          const sp = (spRows && spRows[0]) || null;
          if (sp?.username) setSellerUsername(sp.username);
        }
      });
    supabase
      .from("stream_shoutouts")
      .select("*")
      .eq("stream_id", id)
      .order("created_at", { ascending: false })
      .then(({ data }) => setShoutouts(data || []));
    (supabase.rpc as any)("list_stream_moderators", { _stream_id: id })
      .then(({ data }: any) => setMods(data || []));
    supabase
      .from("stream_chat_actions")
      .select("*")
      .eq("stream_id", id)
      .order("created_at", { ascending: false })
      .then(({ data }) => setChatActions(data || []));
    supabase
      .from("break_slots")
      .select("*")
      .eq("stream_id", id)
      .is("released_at", null)
      .order("created_at")
      .then(({ data }) => setBreakSlots(data || []));

    const ch = supabase
      .channel(`live-${id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages", filter: `stream_id=eq.${id}` },
        async (p) => {
          // Only a freshly authorized read may supply message content or notifications.
          let rows = await refreshAudienceChat.current();
          if (!active || activeViewer.current !== user?.id) return;
          let msg = rows.find((row) => row.id === (p.new as any)?.id);
          // The read that was already running may have started before this message was saved: read once more.
          if (!msg) { rows = await refreshAudienceChat.current(); if (!active || activeViewer.current !== user?.id) return; msg = rows.find((row) => row.id === (p.new as any)?.id); }
          if (!msg) return;
          // 🆕 Viewer-side SOLD banner: parse the system "🏆 Bid #N — \"item\" sold to @user for $X"
          if (msg?.is_system && typeof msg.body === "string" && msg.body.startsWith("🏆")) {
            const match = msg.body.match(/"(.+?)" sold to @(\S+) for \$([\d.]+)/);
            if (match) {
              setSoldBanner({
                key: Date.now(),
                item: match[1],
                user: match[2],
                amount: Number(match[3]),
              });
              playSfx("sold");
            }
          }
          // Tip / promotion / shoutout audio cues
          if (msg?.is_system && typeof msg.body === "string") {
            if (msg.body.startsWith("💸")) playSfx("shoutout");
            else if (msg.body.startsWith("🔥")) playSfx("promote");
          }
          // 🔔 Private audience message (mods_only/host_mods) → ping staff only
          const audVal = msg?.audience;
          if (
            (audVal === "mods_only" || audVal === "host_mods") &&
            msg.user_id && msg.user_id !== user?.id &&
            isStaffRef.current
          ) {
            // Discreet: the alert never shows the private text itself.
            toast.message("New private team message", { duration: 2500 });
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "live_streams", filter: `id=eq.${id}` },
        (p) => {
          const next = p.new as any;
          // 🆕 Detect anti-snipe extension to flash UI
          setStream((prev: any) => {
            if (prev && next.snipe_extends > (prev.snipe_extends || 0)) {
              setSnipeFlash(true);
              setTimeout(() => setSnipeFlash(false), 1500);
            }
            // 🆕 Bid increase → SFX (for viewers) + hype tick
            if (
              prev &&
              Number(next.current_bid || 0) > Number(prev.current_bid || 0) &&
              next.current_bidder_id
            ) {
              playSfx("bid", 0.4);
              setHypeTick(Date.now());
            }
            return mergePublicStreamUpdate(prev, next);
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "stream_shoutouts",
          filter: `stream_id=eq.${id}`,
        },
        (p: any) => {
          const s = p.new;
          setShoutouts((cur) => [s, ...cur]);
          // Pop a prominent overlay so it's instantly visible to everyone.
          setShoutoutOverlay({
            id: s.id,
            username: s.buyer_username,
            amount: Number(s.amount),
            message: s.message,
          });
          setTimeout(
            () => setShoutoutOverlay((cur) => (cur?.id === s.id ? null : cur)),
            5000,
          );
          playSfx("shoutout");
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "stream_promotions",
          filter: `stream_id=eq.${id}`,
        },
        (p: any) => {
          const row = p.new || p.old;
          if (!row) return;
          if (row.status !== "paid") return;
          const pid = row.id;
          setPromoOverlay({
            id: pid,
            username: row.promoter_username,
            amount: Number(row.amount),
            message: row.message,
          });
          setTimeout(() => {
            setPromoOverlay((cur) => (cur?.id === pid ? null : cur));
          }, 5000);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "stream_moderators",
          filter: `stream_id=eq.${id}`,
        },
        () => {
          (supabase.rpc as any)("list_stream_moderators", { _stream_id: id })
            .then(({ data, error }: any) => { if (!error) setMods(data || []); });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "stream_moderators",
          filter: `stream_id=eq.${id}`,
        },
        () => {
          (supabase.rpc as any)("list_stream_moderators", { _stream_id: id })
            .then(({ data }: any) => setMods(data || []));
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "stream_mod_messages",
          filter: `stream_id=eq.${id}`,
        },
        (p) => {
          // Realtime is only an invalidation hint, never authorization or a payload source.
          refreshModChat.current();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "stream_chat_actions",
          filter: `stream_id=eq.${id}`,
        },
        (p) => setChatActions((a) => [p.new, ...a]),
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "break_slots", filter: `stream_id=eq.${id}` },
        (p) => setBreakSlots((s) => [...s, p.new]),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "break_slots", filter: `stream_id=eq.${id}` },
        (p) => setBreakSlots((s) =>
          (p.new as any).released_at
            ? s.filter((x) => x.id !== (p.new as any).id) // expired unpaid hold: spot is free again
            : s.map((x) => (x.id === (p.new as any).id ? p.new : x)),
        ),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "stream_tips", filter: `stream_id=eq.${id}` },
        (p) => {
          const t: any = p.new || p.old;
          if (!t || t.status !== "paid") return;
          setTipOverlay({
            id: t.id,
            username: t.buyer_username,
            amount: Number(t.amount),
            message: t.message,
          });
          setTimeout(() => setTipOverlay((cur) => (cur && cur.id === t.id ? null : cur)), 5000);
        },
      )
      .subscribe((status) => { if (active) setRoomSyncOk(status === "SUBSCRIBED"); });
    return () => {
      active = false;
      setStream(null);
      supabase.removeChannel(ch);
    };
  }, [id, user?.id]);

  // Missed-update recovery. Bids, the timer, the show's status and chat normally arrive over the live-update
  // channel. Whenever that channel is not connected (a busy connection, a sleeping phone, a network change) the
  // page reads the same facts itself every few seconds, and once more the moment it returns, so nothing is lost.
  useEffect(() => {
    let cancelled = false;
    const catchUp = async () => {
      const { data } = await supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as '*').eq("id", id).maybeSingle();
      if (cancelled || !data) return;
      setStream((prev: any) => (prev ? mergePublicStreamUpdate(prev, data) : prev));
      void refreshAudienceChat.current();
    };
    const onWake = () => { if (document.visibilityState === "visible") void catchUp(); };
    window.addEventListener("online", onWake);
    document.addEventListener("visibilitychange", onWake);
    const timer = roomSyncOk ? null : window.setInterval(() => { void catchUp(); }, 3000);
    if (roomSyncOk) void catchUp();
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      window.removeEventListener("online", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [id, roomSyncOk]);

  // Presence: the viewer count, and the "joined / left the live" notices. Notices are worked out on each
  // viewer's own screen (liveActivity) and are never written to the chat: one entry per account, so a second
  // device, a refresh or a short reconnection announces nothing, and a busy show gets grouped lines.
  const [activityNotices, setActivityNotices] = useState<ActivityNotice[]>([]);
  const [hideActivity, setHideActivity] = useState(false);
  useEffect(() => { try { setHideActivity(window.localStorage.getItem(HIDE_ACTIVITY_KEY) === "1"); } catch { /* private browsing */ } }, []);
  const toggleHideActivity = () => setHideActivity((v) => { try { window.localStorage.setItem(HIDE_ACTIVITY_KEY, v ? "0" : "1"); } catch { /* private browsing */ } return !v; });
  const activityExcludedRef = useRef<Set<string>>(new Set());
  const presenceNameRef = useRef("viewer");
  // K.O.: the host's saved "Accept KickOut Requests" choice is applied to each show they open, so it never resets.
  const koHostActive = !!isSeller && !!stream && stream.status !== "ended" && stream.mode !== "show_off";
  const koAcceptChoice = useKoAcceptPreference(user?.id, koHostActive);
  const koIncoming = useKoIncomingRequests(stream?.id, koHostActive);
  const koShowAccepts = stream?.ko_accepts_requests === true;
  const koAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!koHostActive || !stream?.id || !koAcceptChoice.ready) return;
    const wanted = koAcceptForShow(koAcceptChoice.saved, koShowAccepts);
    const mark = `${stream.id}:${wanted}`;
    if (wanted === koShowAccepts || koAppliedRef.current === mark) return;
    koAppliedRef.current = mark;
    void supabase.from("live_streams").update({ ko_accepts_requests: wanted }).eq("id", stream.id).then(({ error }) => {
      if (error) { koAppliedRef.current = null; return; }
      setStream((previous: any) => previous ? { ...previous, ko_accepts_requests: wanted } : previous);
    });
  }, [koHostActive, stream?.id, koAcceptChoice.ready, koAcceptChoice.saved, koShowAccepts]);
  // Saved on the account first, then applied to this show, so the choice is still there for the next show.
  async function saveKoAccept(on: boolean) {
    if (!stream?.id) throw new Error("No show");
    koAppliedRef.current = `${stream.id}:${on}`;
    try {
      await koAcceptChoice.save(on);
      const { error } = await supabase.from("live_streams").update({ ko_accepts_requests: on }).eq("id", stream.id);
      if (error) throw error;
      setStream((previous: any) => previous ? { ...previous, ko_accepts_requests: on } : previous);
    } catch (error) {
      koAppliedRef.current = null;
      throw error;
    }
  }
  const presenceTrackRef = useRef<((name: string) => void) | null>(null);
  useEffect(() => {
    presenceNameRef.current = profile?.username || "viewer";
    presenceTrackRef.current?.(presenceNameRef.current);
  }, [profile?.username]);
  useEffect(() => {
    if (!id) return;
    const myKey = user?.id || `guest-${Math.random().toString(36).slice(2, 10)}`;
    let state = newActivityState();
    setActivityNotices([]);
    let synced = false;
    let subscribed = false;
    let cancelled = false;
    const ch = supabase.channel(`presence-${id}`, { config: { presence: { key: myKey } } });
    const roster = () => Object.entries(ch.presenceState() as Record<string, any[]>).map(([key, entries]) => liveNoticeMember(key, entries));
    const step = () => {
      if (!synced) return;
      const result = stepActivity(state, roster(), Date.now(), myKey, activityExcludedRef.current);
      state = result.state;
      if (result.notices.length > 0) setActivityNotices((cur) => [...cur, ...result.notices].slice(-30));
    };
    ch.on("presence", { event: "sync" }, () => {
      synced = true;
      setViewerCount(Object.keys(ch.presenceState()).length);
      step();
    });
    // A member who leaves is announced only after the grace time, so the roster is rechecked on a timer.
    const timer = window.setInterval(step, 1000);
    // Navigation removes the channel below; closing the page should also release presence promptly.
    // Do not untrack on visibilitychange: a hidden tab can still be watching the show.
    const leavePage = () => { void ch.untrack(); };
    const returnPage = () => { presenceTrackRef.current?.(presenceNameRef.current); };
    window.addEventListener("pagehide", leavePage);
    window.addEventListener("pageshow", returnPage);
    presenceTrackRef.current = (name) => {
      // Usernames always show on join and leave lines (Owner rule). The account key preserves reconnect dedupe.
      if (subscribed && !cancelled) void ch.track({ username: name, liveNoticeOptIn: true, quiet: false });
    };
    ch.subscribe((status) => {
      if (status !== "SUBSCRIBED") { subscribed = false; synced = false; return; }
      if (cancelled) return;
      subscribed = true;
      presenceTrackRef.current?.(presenceNameRef.current);
    });
    return () => {
      cancelled = true;
      presenceTrackRef.current = null;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", leavePage);
      window.removeEventListener("pageshow", returnPage);
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);
  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("preferred_currency")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.preferred_currency) setViewerCurrency(data.preferred_currency as Currency);
      });
  }, [user?.id]);

  // 🆕 Auto-open viewer break drawer only when host pins it; otherwise never force it open/closed.
  useEffect(() => {
    if (!stream) return;
    if (stream.break_force_visible && stream.break_mode === "open") {
      setShowViewerBreak(true);
    } else if (stream.break_mode !== "open" || !stream.break_force_visible) {
      setShowViewerBreak(false);
    }
  }, [stream?.break_force_visible, stream?.break_mode]);

  useEffect(() => {
    if (!breakSlots.length) return;
    setSelectedBreakSlots((slots) =>
      slots.filter((n) => !breakSlots.some((s) => s.slot_number === n)),
    );
  }, [breakSlots]);

  // 🆕 5-second hold: if viewer doesn't claim in time, release selections
  useEffect(() => {
    if (!selectionDeadline) {
      setSelectionCountdown(0);
      return;
    }
    const tick = () => {
      const ms = selectionDeadline - Date.now();
      if (ms <= 0) {
        setSelectedBreakSlots([]);
        setSelectionDeadline(null);
        setSelectionCountdown(0);
        toast.message("Selection expired — slot released");
      } else {
        setSelectionCountdown(Math.ceil(ms / 1000));
      }
    };
    tick();
    const iv = setInterval(tick, 200);
    return () => clearInterval(iv);
  }, [selectionDeadline]);

  // 🆕 Block bidding/buying when there's an unpaid order in THIS stream.
  // Stream-scoped only — a pending order in a different stream no longer
  // blocks bidding here. The actual surfacing is via openStreamFixPayment
  // below (pops FixPaymentModal inline instead of routing to /orders).
  const [unpaidOrders, setUnpaidOrders] = useState(0);
  useEffect(() => {
    if (!user || !id) {
      setUnpaidOrders(0);
      return;
    }
    const refresh = () =>
      supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("buyer_id", user.id)
        .eq("stream_id", id)
        .in("payment_status", ["awaiting_payment", "failed"])
        .then(({ count }) => setUnpaidOrders(count ?? 0));
    refresh();
    const ch = supabase
      .channel(`unpaid-${user.id}-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `buyer_id=eq.${user.id}` },
        refresh,
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [user?.id, id]);

  // 🆕 Phase 3 — auto-charge on auction win.
  // Listen for THIS buyer's awaiting_payment orders in THIS stream. As soon
  // as the server-side finalize_auction_round inserts the order, call the
  // off-session charge so the buyer never leaves the livestream.
  // On failure, surface FixPaymentModal so they can retry / swap card.
  const [failedOrder, setFailedOrder] = useState<{ id: string; title: string; amount: number; stream_id: string | null; reason?: string | null } | null>(null);
  const [fixPaymentOpen, setFixPaymentOpen] = useState(false);
  const chargedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!user || !id) return;
    const tryCharge = async (orderId: string) => {
      if (chargedRef.current.has(orderId)) return;
      chargedRef.current.add(orderId);
      try {
        const { chargeAuctionWinner } = await import("@/lib/auctionCharge.functions");
        const res = await chargeAuctionWinner({ data: { orderId } });
        if (res.status === "authorized") {
          toast.success("✓ Card hold placed · captured when the show ends");
          smartCheckout.refresh();
        } else if (res.status === "processing") {
          toast.success("✓ Card charged · confirming payment");
        } else if (res.status === "failed" || res.status === "requires_action") {
          smartCheckout.refresh();
          // Order info for the modal
          const { data: o } = await supabase
            .from("orders")
            .select("id,title,amount,stream_id")
            .eq("id", orderId).maybeSingle();
          // The server's own reason travels with the win, so the buyer reads why instead of a general failure.
          if (o) { setFailedOrder({ ...(o as any), amount: Number((o as any).amount), reason: res.status === "failed" ? memberErrorText(res.message, "The payment did not go through. Try again or use a different card.") : tx("Your bank needs you to confirm this payment. Retry and complete your bank's check.") }); setFixPaymentOpen(true); }
        }
      } catch (e) {
        console.warn("auto-charge failed", e);
      }
    };

    // On mount, scan recent awaiting_payment orders for this buyer in this stream.
    supabase
      .from("orders")
      .select("id,title,amount,stream_id,payment_status")
      .eq("buyer_id", user.id)
      .eq("stream_id", id)
      .in("payment_status", ["awaiting_payment", "failed"])
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        (data || []).forEach((o: any) => {
          if (o.payment_status === "awaiting_payment") tryCharge(o.id);
          else if (o.payment_status === "failed") {
            setFailedOrder({ id: o.id, title: o.title, amount: Number(o.amount), stream_id: o.stream_id });
          }
        });
      });

    const ch = supabase
      .channel(`autocharge-${user.id}-${id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders", filter: `buyer_id=eq.${user.id}` },
        (p: any) => {
          const row = p.new;
          if (row?.stream_id !== id) return;
          if (row?.payment_status === "awaiting_payment") tryCharge(row.id);
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders", filter: `buyer_id=eq.${user.id}` },
        (p: any) => {
          const row = p.new;
          if (row?.stream_id !== id) return;
          if (row?.payment_status === "failed") {
            setFailedOrder({ id: row.id, title: row.title, amount: Number(row.amount), stream_id: row.stream_id });
            setFixPaymentOpen(true);
          } else if (row?.payment_status === "paid" || row?.payment_status === "cancelled" || row?.payment_status === "refunded") {
            setFailedOrder((cur) => (cur?.id === row.id ? null : cur));
            setFixPaymentOpen((open) => (failedOrder?.id === row.id ? false : open));
          }
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user?.id, id]);

  // 🆕 For Giveaway eligibility — does the current viewer follow the host / has bought from them?
  useEffect(() => {
    if (!user || !stream?.seller_id || user.id === stream.seller_id) {
      setIsFollowingHost(false);
      setIsPastBuyer(false);
      return;
    }
    supabase
      .from("follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("follower_id", user.id)
      .eq("followee_id", stream.seller_id)
      .then(({ count }) => setIsFollowingHost((count ?? 0) > 0));
    // 🆕 "Past buyers" = bought in THIS stream only (not across all past streams)
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("buyer_id", user.id)
      .eq("seller_id", stream.seller_id)
      .eq("stream_id", id)
      .then(({ count }) => setIsPastBuyer((count ?? 0) > 0));
  }, [user?.id, stream?.seller_id]);

  // 🆕 Live viewer presence (DB-backed; heartbeat + 1-min idle removal). Used for viewer list.
  // A member removed from this show is no longer counted or listed as watching it.
  const removedByAction = !!user && stream?.seller_id !== user.id && liveRestriction(chatActions, user.id, Date.now()) === "removed";
  const { viewers: liveViewers } = useStreamPresence(
    id || null,
    removedByAction ? null : user?.id || null,
    profile?.username || null,
    profile?.avatar_url || null,
  );

  // Revalidate on every read, membership event, focus and bounded heartbeat.
  useEffect(() => {
    let cancelled = false;
    const requests = audienceRequests.current;
    requests.cancel(); setMessages([]);
    // One read at a time: a request made while one is running waits for it and then runs once more, so frequent
    // catch-up reads can never cancel each other and leave the chat empty. Private rows stay on screen only
    // while each fresh read still returns them; a refused or failed read removes them at once.
    let inflight: Promise<any[]> | null = null;
    let queued = false;
    const refresh = (): Promise<any[]> => {
      if (inflight) { queued = true; return inflight; }
      inflight = (async () => {
        const version = requests.begin();
        const rows = await readAuthorizedAudienceChat(supabase, id, user?.id).catch(() => null);
        if (cancelled || !requests.current(version)) return [];
        if (rows) setMessages(rows);
        else setMessages((current) => current.filter((row) => row.audience === "public"));
        return rows ?? [];
      })().finally(() => { inflight = null; if (queued && !cancelled) { queued = false; void refresh(); } });
      return inflight;
    };
    refreshAudienceChat.current = refresh;
    void refresh();
    const channel = supabase.channel(`audience-chat-access-${id}-${user?.id ?? "guest"}`);
    for (const table of ["stream_collab_invites", "stream_collab_join_requests", "stream_collab_participants", "stream_moderators"]) {
      channel.on("postgres_changes" as any, { event: "*", schema: "public", table, filter: `stream_id=eq.${id}` } as any, () => { void refresh(); });
    }
    // A removal carries only the record's own id, so it cannot be matched to this show: any removal rechecks at once.
    channel.on("postgres_changes" as any, { event: "DELETE", schema: "public", table: "stream_moderators" } as any, () => { void refresh(); });
    channel.subscribe();
    // Platform roles send no live updates. Listening for them on the channel above made the service refuse that
    // whole channel, so a promotion or removal reached the Private Team Chat only with the next timed check. They
    // keep a channel of their own, which may be refused without silencing anything else.
    const rolesChannel = user ? supabase.channel(`audience-chat-roles-${id}-${user.id}`)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "user_roles", filter: `user_id=eq.${user.id}` } as any, () => { void refresh(); }) : null;
    rolesChannel?.subscribe();
    const timer = window.setInterval(() => { void refresh(); }, 15000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true; requests.cancel(); refreshAudienceChat.current = async () => [];
      window.clearInterval(timer); window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
      if (rolesChannel) void supabase.removeChannel(rolesChannel);
    };
  }, [user?.id, id]);

  // Dedicated staff chat has a separate audience boundary, rechecked on each read.
  useEffect(() => {
    let cancelled = false;
    const requests = chatRequests.current;
    requests.cancel();
    setModChat([]); setStaffAccess(null);
    if (!user || !id) return;
    const viewerId = user.id;
    const refresh = async () => {
      const version = requests.begin();
      // The account or show changing clears everything above. A routine re-check keeps the screen steady and
      // applies its answer the moment it arrives, so staff tools no longer blink every few seconds; a "no"
      // still removes the private content immediately.
      const rows = await readAuthorizedModChat(supabase, id, viewerId).catch(() => null);
      if (cancelled || !requests.current(version)) return;
      setStaffAccess({ streamId: id, userId: viewerId, allowed: rows !== null });
      setModChat(rows ?? []);
    };
    refreshModChat.current = () => { void refresh(); };
    void refresh();
    const channel = supabase.channel(`mod-chat-access-${id}-${viewerId}`);
    for (const table of ["stream_collab_invites", "stream_collab_join_requests", "stream_collab_participants", "stream_moderators"]) {
      channel.on("postgres_changes" as any, { event: "*", schema: "public", table, filter: `stream_id=eq.${id}` } as any, () => { void refresh(); });
    }
    // A removal carries only the record's own id, so it cannot be matched to this show: any removal rechecks at once.
    channel.on("postgres_changes" as any, { event: "DELETE", schema: "public", table: "stream_moderators" } as any, () => { void refresh(); });
    channel.subscribe();
    const timer = window.setInterval(() => { void refresh(); }, 15000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true; requests.cancel(); refreshModChat.current = () => {};
      window.clearInterval(timer); window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [user?.id, id]);

  // 🆕 Load Spin Wheel + slots, subscribe to realtime updates
  useEffect(() => {
    let cancelled = false;
    async function loadWheel() {
      const { data: w } = await supabase
        .from("spin_wheels")
        .select("*")
        .eq("stream_id", id)
        .maybeSingle();
      if (cancelled) return;
      setWheel(w || null);
      if (w) {
        const { data: ss } = await supabase
          .from("wheel_slots")
          .select("*")
          .eq("wheel_id", w.id)
          .order("position");
        if (!cancelled) setWheelSlots((ss || []) as WheelSlot[]);
      } else {
        setWheelSlots([]);
      }
    }
    loadWheel();
    const ch = supabase
      .channel(`wheel-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spin_wheels", filter: `stream_id=eq.${id}` },
        (p) => {
          const next: any = p.new;
          setWheel(next || null);
          // Auto-open the wheel for everyone the moment a spin starts
          if (next?.is_spinning) {
            wheelLandedRef.current = null;
            setShowWheelOverlay(true);
          }
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "wheel_slots" }, async () => {
        // Re-fetch slots whenever any change occurs (small table, host-only writes)
        const wid =
          wheel?.id ||
          (await supabase.from("spin_wheels").select("id").eq("stream_id", id).maybeSingle()).data
            ?.id;
        if (!wid) return;
        const { data: ss } = await supabase
          .from("wheel_slots")
          .select("*")
          .eq("wheel_id", wid)
          .order("position");
        setWheelSlots((ss || []) as WheelSlot[]);
      })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "wheel_spins", filter: `stream_id=eq.${id}` },
        (p) => {
          const r: any = p.new;
          setWheelWinnerPopup({ slot: r.slot_label, winner: r.winner_username });
          setTimeout(() => setWheelWinnerPopup(null), 6000);
        },
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 🆕 Track latest giveaway (status + ends_at) so the announcement bubble can tick live and auto-hide.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const { data } = await supabase
        .from("giveaways")
        .select("*")
        .eq("stream_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!cancelled) setActiveGiveaway(data || null);
    }
    load();
    const ch = supabase
      .channel(`giveaway-status-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "giveaways", filter: `stream_id=eq.${id}` },
        (p) => setActiveGiveaway((p.new as any) || (p.old as any) || null),
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
  }, [id]);

  // Card spotlight realtime — host broadcasts scanned cards, viewers receive.
  useEffect(() => {
    if (!id) return;
    const ch = supabase.channel(`spotlight-${id}`);
    ch.on("broadcast", { event: "show" }, ({ payload }) => {
      if (!isSeller) setHypeCard(payload as any);
    });
    ch.on("broadcast", { event: "hide" }, () => {
      if (!isSeller) setHypeCard(null);
    });
    ch.subscribe();
    spotlightChanRef.current = ch;
    return () => {
      spotlightChanRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [id, isSeller]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Seller capture modes:
  //   - usingObs:        Cloudflare HLS exists, no WHIP → seller broadcasts via OBS, no in-browser cam
  //   - usingCompositor: Cloudflare HLS + WHIP URL → seller broadcasts canvas-composited multi-cam from browser
  //   - else:            legacy in-app camera preview only
  // Companion Mode: the seller's second device (usually the phone) opening a show that another of their devices
  // is already broadcasting. It never starts a second broadcast; it shows the running show and works as a remote
  // control for auctions, items and chat. The video service, asked through the server, says whether a broadcast
  // is connected; a device that started the broadcast remembers it and stays the host after a reload.
  const browserHost = !!isSeller && !!stream?.cf_playback_hls && !!stream?.cf_whip_url;
  const [broadcastsHere, setBroadcastsHere] = useState(() => typeof window !== "undefined" && broadcastsFromThisDevice(id, safeLocalStore()));
  const [broadcastElsewhere, setBroadcastElsewhere] = useState<"unknown" | "yes" | "no">("unknown");
  const companionState = companionDecision({ browserHost, broadcastsHere, status: stream?.status, elsewhere: broadcastElsewhere });
  const companionMode = companionState === "companion";
  useEffect(() => {
    if (companionState !== "pending") return;
    let cancelled = false;
    checkBroadcastReadyFn({ data: { streamId: id } }).then(
      // Only a clear "nothing is connected" (or a show with nothing to ask) lets this device broadcast. When the
      // video service gives no answer, the device stays a companion: a second broadcast is never started on a
      // guess, and "Broadcast from this device instead" remains the way to recover.
      (answer) => { if (!cancelled) setBroadcastElsewhere(broadcastElsewhereFrom(answer)); },
      () => { if (!cancelled) setBroadcastElsewhere("yes"); },
    );
    return () => { cancelled = true; };
  }, [companionState, id, checkBroadcastReadyFn]);
  const takeOverBroadcast = () => {
    if (!window.confirm("Broadcast from this device instead? Stop the broadcast on your other device first, or viewers may see the picture switch back and forth.")) return;
    rememberBroadcastDevice(id, safeLocalStore());
    setBroadcastsHere(true);
  };
  const usingCompositor = browserHost && companionState === "host";
  const usingObs = !!stream?.cf_playback_hls && !usingCompositor;
  // A real outside encoder (OBS). A companion device shows the running broadcast the same way but is not one.
  const externalEncoderShow = usingObs && companionState === "host";
  const flexNeedsCameraSetup =
    stream?.mode === "show_off" && !!isSeller && stream?.status !== "ended" && !usingCompositor && companionState === "host";
  const hostStudio = useStudio({
    whipUrl: isSeller ? stream?.cf_whip_url ?? null : null,
    autoPublish: !!stream && canAutoPublishBrowser(stream.status, !!isSeller && usingCompositor, !!stream?.cf_whip_url),
    storageKey: id,
  });
  useEffect(() => {
    if (!hostStudio.publishing || broadcastsHere) return;
    rememberBroadcastDevice(id, safeLocalStore());
    setBroadcastsHere(true);
  }, [hostStudio.publishing, broadcastsHere, id]);
  const terminateSession = useServerFn(endLiveSession);
  // The host's device tells the server whether its broadcast is reaching viewers. While it is confirmed down the
  // server refuses new bids (existing bids, rounds and orders stand). Viewers never report, so one viewer's own
  // connection problem cannot pause the show.
  const hostFeedsDownRef = useRef(false);
  const broadcastInput = useRef<BroadcastInput | null>(null);
  broadcastInput.current = { isHost: !!isSeller && companionState === "host", showLive: stream?.status === "live", sellsItems: stream?.mode !== "show_off" && stream?.stream_type !== "show_off", externalEncoder: !!isSeller && externalEncoderShow, browserBroadcast: usingCompositor, publishState: hostStudio.publishState, reconnectingForMs: 0, noPicture: hostFeedsDownRef.current, noPictureForMs: 0 };
  useEffect(() => {
    if (!isSeller) return;
    let last: BroadcastReport | null = null, lastAt = 0, since: number | null = null, dark: number | null = null;
    const tick = () => {
      const input = broadcastInput.current;
      if (!input) return;
      since = input.publishState === "reconnecting" ? since ?? Date.now() : null;
      dark = input.noPicture ? dark ?? Date.now() : null;
      const report = broadcastReport({ ...input, reconnectingForMs: since ? Date.now() - since : 0, noPictureForMs: dark ? Date.now() - dark : 0 });
      if (!report) { last = null; return; }
      if (!shouldSendReport(report, last, Date.now() - lastAt)) return;
      last = report; lastAt = Date.now();
      void supabase.rpc("report_broadcast_health" as any, { _stream_id: id, _state: report }).then(({ error }) => { if (error) last = null; });
    };
    tick();
    const timer = setInterval(tick, 2000);
    return () => clearInterval(timer);
  }, [isSeller, id]);
  const activateObs = useServerFn(activateOwnObsStream);
  const [activatingObs, setActivatingObs] = useState(false);
  // OBS sale shows: the page cannot take item photos or sale clips, so the host must acknowledge that before selling.
  const obsEvidenceApplies = !!isSeller && stream?.status !== "ended" && obsEvidenceNoticeApplies({ externalEncoder: externalEncoderShow, isFlex: stream?.mode === "show_off" });
  const [obsEvidenceAck, setObsEvidenceAckState] = useState(false);
  const [obsGateOpen, setObsGateOpen] = useState(false);
  useEffect(() => {
    if (!obsEvidenceApplies || !user?.id) return;
    const ok = readObsEvidenceAck(user.id, tabStore());
    setObsEvidenceAckState(ok);
    if (!ok) setObsGateOpen(true);
  }, [obsEvidenceApplies, user?.id]);
  const setObsEvidenceAck = (v: boolean) => { setObsEvidenceAckState(v); saveObsEvidenceAck(user?.id, tabStore(), v); };
  /** False (and reopens the notice) while an OBS sale show has not been acknowledged. */
  function obsEvidenceCleared(): boolean {
    if (mayStartShow({ externalEncoder: obsEvidenceApplies, isFlex: false, acknowledged: obsEvidenceAck })) return true;
    setObsGateOpen(true);
    toast.error(OBS_EVIDENCE_BLOCKED);
    return false;
  }
  useEffect(() => {
    if (!hostStudio.publishing || !stream || !isSeller || !user || stream.status !== 'scheduled') return;
    let cancelled = false;
    void (async () => {
      const patch = ingestConnectedFields(stream.started_at ?? new Date().toISOString());
      const { data: updated, error } = await supabase.from('live_streams').update(patch).eq('id', id).eq('seller_id', user.id).eq('status', 'scheduled').select('id').maybeSingle();
      if (cancelled) return;
      if (error || updated?.id !== id) return toast.error('Camera connected, but the room changed before activation. Please retry.');
      setStream((previous: any) => previous ? { ...previous, ...patch } : previous);
      notifyGoingLive({ data: { streamId: id } }).catch(() => {});
      toast.success('Broadcast connected — your room is now LIVE');
    })();
    return () => { cancelled = true; };
  }, [hostStudio.publishing, stream?.id, stream?.status, isSeller, id, user?.id]);
  useEffect(() => {
    if (stream?.status !== 'ended' && stream?.status !== 'paused') return;
    hostStudio.stopPublish();
    for (const source of hostStudio.sources) hostStudio.removeSource(source.id);
    stopLegacyCameraPreview();
    if (stream?.status === 'ended') setCallJoined(false);
  }, [stream?.status, hostStudio.stopPublish, stopLegacyCameraPreview]);
  // The automatic crop exists for outside encoders (OBS), which reach viewers over HLS. A browser broadcast arrives
  // over WebRTC already composed by the seller, so it is always shown centred and at its own size.
  const cropMetrics = liveSource === "hls" ? obsMetrics : null;
  const obsTinyFeed =
    !!cropMetrics &&
    (cropMetrics.hasLargeBlackBorders ||
      (!!cropMetrics.activeWidthRatio && cropMetrics.activeWidthRatio < 0.72) ||
      (!!cropMetrics.activeHeightRatio && cropMetrics.activeHeightRatio < 0.72));
  const obsScale =
    obsDisplayMode === "horizontal"
      ? 1
      : obsDisplayMode === "vertical"
        ? Math.max(
            cropMetrics?.recommendedZoom ?? 1,
            cropMetrics?.orientation === "horizontal" ? 1.35 : 1,
          )
        : obsDisplayMode === "fit" || obsTinyFeed
          ? (cropMetrics?.recommendedZoom ?? 1)
          : 1;
  const obsPositionX = cropMetrics?.activeCenterX ?? 50;
  const obsPositionY = cropMetrics?.activeCenterY ?? 50;
  const hlsLooksBlank = !!obsMetrics?.canAnalyzeFrame && (obsMetrics.activeAreaRatio ?? 0) < 0.03;
  const obsVideoStyle = {
    objectFit: (cameraFit === "fit" ? "contain" : "cover") as "contain" | "cover",
    objectPosition: `${obsPositionX}% ${obsPositionY}%`,
    transform: `scale(${cameraFit === "fit" ? 1 : obsScale})`,
    transformOrigin: `${obsPositionX}% ${obsPositionY}%`,
    transition: "transform 220ms ease, object-position 220ms ease",
  };
  const obsPreviewAspectClass =
    obsDisplayMode === "horizontal" ||
    (obsDisplayMode === "auto" && obsMetrics?.orientation === "horizontal")
      ? "aspect-video"
      : "aspect-[9/16]";
  useEffect(() => {
    if (!isSeller || !stream || stream.status !== "live" || usingObs || usingCompositor) return;
    let cancelled = false;
    (async () => {
      try {
        const { stream: s } = await openCameraWithOptionalMic(
          (constraints) => navigator.mediaDevices.getUserMedia(constraints),
          { facingMode: { ideal: "environment" } },
          true,
        );
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        camStream.current = s;
        setLegacyHostStream(s);
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
      } catch {
        /* ignore */
      }
    })();
    // If anyone else (the in-browser studio, the scanner) asks for a camera,
    // release ours immediately so the OS can hand it over without a
    // "device already in use" error.
    const onRelease = () => stopLegacyCameraPreview();
    const onPageHide = () => stopLegacyCameraPreview();
    window.addEventListener("pb:release-cameras", onRelease);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      cancelled = true;
      window.removeEventListener("pb:release-cameras", onRelease);
      window.removeEventListener("pagehide", onPageHide);
      stopLegacyCameraPreview();
    };
  }, [isSeller, stream?.status, usingObs, usingCompositor, stopLegacyCameraPreview]);

  useEffect(() => {
    if (!isSeller || !usingCompositor || !hostStudio.canvas || !videoRef.current) return;
    stopLegacyCameraPreview();
    const s = hostStudio.canvas.captureStream(30);
    videoRef.current.srcObject = s;
    videoRef.current.play().catch(() => {});
    return () => {
      s.getTracks().forEach((t) => t.stop());
      if (videoRef.current?.srcObject === s) videoRef.current.srcObject = null;
    };
  }, [isSeller, usingCompositor, hostStudio.canvas, stopLegacyCameraPreview]);

  const liveStudioAutoStartedRef = useRef(false);
  const [pendingHostCameraIds, setPendingHostCameraIds] = useState<string[]>([]);
  const [startingHostCameras, setStartingHostCameras] = useState(false);
  const [pendingCameraRemovalId, setPendingCameraRemovalId] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingCameraRemovalId) return;
    if (!hostStudio.sources.some((s) => s.id === pendingCameraRemovalId)) {
      setPendingCameraRemovalId(null);
      return;
    }
    const timeout = window.setTimeout(() => setPendingCameraRemovalId(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [pendingCameraRemovalId, hostStudio.sources]);
  useEffect(() => {
    if (!isSeller || !usingCompositor || liveStudioAutoStartedRef.current) return;
    liveStudioAutoStartedRef.current = true;
    const handoffStreams = takeStudioCameraStreams(id);
    if (handoffStreams.length > 0) {
      handoffStreams.forEach((handoff) => {
        hostStudio.addExternalStream(handoff.stream, handoff.label, "camera", {
          deviceId: handoff.deviceId,
          groupId: handoff.groupId,
        });
      });
      window.sessionStorage.removeItem(`studio:${id}:cameraDeviceIds`);
      setPendingHostCameraIds([]);
      setShowHostCameraEditor(true);
      hostStudio.setScene("freeform");
      toast.success(
        `${handoffStreams.length} camera${handoffStreams.length === 1 ? "" : "s"} live`,
      );
      return;
    }
    let ids: string[] = [];
    try {
      ids = JSON.parse(window.sessionStorage.getItem(`studio:${id}:cameraDeviceIds`) || "[]")
        .filter(Boolean)
        .slice(0, 3);
    } catch {}
    if (stream?.mode === "show_off") {
      setShowHostCameraEditor(true);
      setHostCameraPanelCollapsed(false);
      hostStudio.setScene("freeform");
    }
    if (ids.length === 0) return;
    setPendingHostCameraIds(ids);
    setShowHostCameraEditor(true);
  }, [isSeller, usingCompositor, id, hostStudio]);

  async function startHostCameras(deviceIds = pendingHostCameraIds) {
    if (startingHostCameras) return;
    setShowHostCameraEditor(true);
    setHostCameraPanelCollapsed(false);
    setStartingHostCameras(true);
    // Eagerly release the legacy host preview (and any other holders) BEFORE
    // touching getUserMedia in the studio — otherwise the browser returns
    // NotReadableError ("camera already being held by the browser or another app").
    stopLegacyCameraPreview();
    try {
      window.dispatchEvent(new CustomEvent("pb:release-cameras"));
    } catch {
      /* ignore */
    }
    await new Promise((r) => setTimeout(r, 250));
    try {
      // If caller passed device ids but they were all empty (labels-only list
      // before permission was granted), force a permission prompt instead of
      // silently re-opening the default camera.
      const requestedAny = deviceIds.length > 0;
      const ids = deviceIds.filter(Boolean).slice(0, 3);
      if (requestedAny && ids.length === 0) {
        await hostStudio.requestCameraPermission?.();
        toast.error("Allow camera access, then tap the camera again.");
        return;
      }
      const knownSourceIds = new Set(hostStudio.sources.map((s) => s.id));
      let added = 0;
      let reused = 0;
      let lastErr: string | null = null;
      if (ids.length === 0) {
        const sourceId = await hostStudio.addCamera();
        if (sourceId && knownSourceIds.has(sourceId)) reused += 1;
        else if (sourceId) {
          knownSourceIds.add(sourceId);
          added += 1;
        } else {
          lastErr = hostStudio.error || null;
        }
      } else {
        for (const deviceId of ids) {
          const sourceId = await hostStudio.addCamera(deviceId);
          if (sourceId && knownSourceIds.has(sourceId)) reused += 1;
          else if (sourceId) {
            knownSourceIds.add(sourceId);
            added += 1;
          } else {
            lastErr = hostStudio.error || lastErr;
          }
        }
      }
      window.sessionStorage.removeItem(`studio:${id}:cameraDeviceIds`);
      setPendingHostCameraIds([]);
      hostStudio.setScene("freeform");
      setShowHostCameraEditor(true);
      if (added > 0) toast.success(`${added} camera${added === 1 ? "" : "s"} ready in cockpit`);
      else if (reused > 0) toast.success("That camera is already ready in cockpit");
      else if (lastErr) toast.error(lastErr);
      else if (hostStudio.error) toast.error(hostStudio.error);
      else
        toast.error(
          "The camera did not start. The reason and what to do are shown under Cameras.",
        );
    } finally {
      setStartingHostCameras(false);
    }
  }

  function openHostCameraControls() {
    // Always (re)open the camera panel — if it was collapsed, hidden, or the
    // cameras were stopped, this button brings everything back.
    setShowHostCameraEditor(true);
    setHostCameraPanelCollapsed(false);
    if (hostStudio.sources.length === 0 && !startingHostCameras) void startHostCameras();
  }

  function removeHostStudioSource(sourceId: string) {
    if (pendingCameraRemovalId !== sourceId) {
      setPendingCameraRemovalId(sourceId);
      return;
    }
    hostStudio.removeSource(sourceId);
    setPendingCameraRemovalId(null);
  }

  const remaining = useMemo(
    () => (stream?.ends_at ? new Date(stream.ends_at).getTime() - now : 0),
    [stream?.ends_at, now],
  );
  const auctionLive = !!stream?.ends_at && remaining > 0 && stream?.status === "live";
  const auctionFinished = !!stream?.ends_at && remaining <= 0;
  const voicePausedForAuction = auctionLive || auctionStartBusy || auctionFinalizing;

  // Live Sale evidence: item photos (F8, voice, camera button, automatic backup) and a short clip per order.
  const evidence = useSaleEvidenceCapture({
    enabled: !!isSeller && stream?.status === "live" && stream?.mode !== "show_off",
    streamId: id,
    userId: user?.id,
    videoRef,
    reservedPhrases: [stream?.voice_trigger_phrase || "next", ...queueVoiceItems.map((q) => q.voice_trigger)],
    externalEncoder: usingObs,
  });

  // Auto-end auction round when timer hits 0 (seller drives this); automatic backup photo at T-2s, only once a bid is accepted
  useEffect(() => {
    if (!isSeller || !stream || stream.status !== "live" || !stream.ends_at) return;
    if (shouldTakeAutoBackup({ remainingMs: remaining, alreadyTaken: snapshotRef.current, bidderId: stream.current_bidder_id, currentBid: stream.current_bid })) {
      snapshotRef.current = true;
      void evidence.takePhoto("auto_backup");
    }
    if (endedRef.current) return;
    if (remaining <= 0) {
      endedRef.current = true;
      finalizeAuctionRound();
    }
  }, [remaining, isSeller, stream?.status]);

  // 🆕 Voice trigger — hybrid multi-command (Web Speech API local keyword spotting).
  // Commands: "start" / "next" / "sold" / "extend" (+10s) / "end".
  // Falls back gracefully on unsupported browsers (e.g. iOS Safari) — host can use manual buttons.
  async function extendCurrentTimer(addSec = 10) {
    if (!isSeller || !stream || !auctionLive) return;
    const cur = stream.ends_at ? new Date(stream.ends_at).getTime() : Date.now();
    const next = new Date(Math.max(cur, Date.now()) + addSec * 1000).toISOString();
    setStream((prev: any) => (prev ? { ...prev, ends_at: next } : prev));
    await supabase.from("live_streams").update({ ends_at: next }).eq("id", id);
    await sendMsg(`⏱ Timer extended +${addSec}s`, true);
  }

  const voicePhrase = (stream?.voice_trigger_phrase || "next").toLowerCase().trim();

  function reserveAuctionStart() {
    if (auctionLive || auctionStartLockRef.current || auctionFinalizingRef.current) return false;
    auctionStartLockRef.current = true;
    setAuctionStartBusy(true);
    return true;
  }

  function releaseAuctionStartLock() {
    auctionStartLockRef.current = false;
    setAuctionStartBusy(false);
  }

  function releaseAuctionFinalizing() {
    auctionFinalizingRef.current = false;
    setAuctionFinalizing(false);
    releaseAuctionStartLock();
  }

  // 🆕 Load per-card voice triggers from the auction queue and keep in sync.
  useEffect(() => {
    if (!isSeller || !id) return;
    let alive = true;
    async function refresh() {
      const { data } = await supabase
        .from("auction_queue" as any)
        .select("id,title,starting_bid,duration_seconds,snipe_price,voice_trigger,trigger_word,status,sold_to,image_url,description,prebid_enabled,sale_type")
        .eq("stream_id", id)
        .eq("status", "queued")
        .is("sold_to", null)
        .or("voice_trigger.not.is.null,trigger_word.not.is.null");
      if (!alive) return;
      const items = ((data as any[]) || [])
        .filter((r) => {
          const trigger = String(r.voice_trigger || r.trigger_word || "").trim();
          return trigger.length > 0;
        })
        .map((r) => ({
          id: r.id as string,
          title: r.title as string,
          starting_bid: Number(r.starting_bid) || 1,
          duration_seconds: Number(r.duration_seconds) || 30,
          snipe_price: r.snipe_price != null ? Number(r.snipe_price) : null,
          voice_trigger: String(r.trigger_word || r.voice_trigger).toLowerCase().trim(),
          trigger_word: r.trigger_word ? String(r.trigger_word).toLowerCase().trim() : null,
          image_url: (r.image_url as string) || null,
          description: (r.description as string) || null,
          prebid_enabled: !!r.prebid_enabled,
          sale_type: (r.sale_type as string) || null,
        }));
      setQueueVoiceItems(items);
    }
    refresh();
    const ch = supabase
      .channel(`voice-queue-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "auction_queue", filter: `stream_id=eq.${id}` },
        refresh,
      )
      .subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [isSeller, id]);

  const voice = useVoiceCommands({
    enabled: !!isSeller && (!!stream?.voice_trigger_enabled || evidence.voiceCommands.length > 0),
    // The photo phrase stays active during a running auction; auction commands keep their own on/off switch.
    commands: [...evidence.voiceCommands, ...(voicePausedForAuction || !stream?.voice_trigger_enabled ? [] : [
      // 🆕 Per-card voice triggers FIRST so specific card phrases win over
      // the generic "next" trigger when both could match the same utterance.
      ...queueVoiceItems.map((q) => ({
        phrase: q.voice_trigger,
        cooldownMs: 1200,
        action: async () => {
          if (!reserveAuctionStart()) return;
          const isPrebid = !!q.prebid_enabled && (q.sale_type === "prebid" || q.sale_type === "either" || q.sale_type == null);
          const launch = async () => {
            let startBid = q.starting_bid;
            // For pre-bid cards: pop the spotlight (same UX as a host scan)
            // and carry the highest existing pre-bid into the live round.
            if (isPrebid) {
              const spotlight = {
                id: `sp-${Date.now()}`,
                name: q.title,
                category: "Trading Card",
                set_guess: "",
                rarity_vibe: "",
                image: q.image_url || "",
                hype_lines: q.description ? [q.description] : [],
              };
              setHypeCard(spotlight as any);
              spotlightChanRef.current?.send({ type: "broadcast", event: "show", payload: spotlight });

              try {
                const { data: topBid } = await supabase
                  .from("prebids" as any)
                  .select("amount")
                  .eq("queue_item_id", q.id)
                  .order("amount", { ascending: false })
                  .limit(1)
                  .maybeSingle();
                const top = Number((topBid as any)?.amount) || 0;
                if (top > startBid) startBid = top;
              } catch {/* ignore */}
            }

            await launchQueuedAuction(() => quickStartAuction({
              item: q.title,
              start: String(startBid),
              timer: String(q.duration_seconds),
              buyNow: q.snipe_price ? String(q.snipe_price) : "",
              reserved: true,
            }), async () => {
              // Mark the queue row as launched only after the round was saved.
              try {
                await supabase
                  .from("auction_queue" as any)
                  .update({ status: "live" })
                  .eq("id", q.id);
              } catch {/* ignore */}
            });
          };
          launch().catch(() => releaseAuctionStartLock());
        },
      })),
      // "next" / custom phrase: end current round and start the next (or just start if idle)
      {
        phrase: `${voicePhrase}|next round|go go go`,
        cooldownMs: 1200,
        action: async () => {
          if (!reserveAuctionStart()) return;
          startAuction({ reserved: true }).catch(() => releaseAuctionStartLock());
        },
      },
      // "start" — start a round when idle
      {
        phrase: "start auction|start round|start now",
        cooldownMs: 1200,
        action: async () => {
          if (!reserveAuctionStart()) return;
          startAuction({ reserved: true }).catch(() => releaseAuctionStartLock());
        },
      },
      // "sold" — finalize current round immediately
      {
        phrase: "sold|going once going twice",
        cooldownMs: 1200,
        action: async () => {
          if (!auctionLive) return;
          endedRef.current = true;
          await finalizeAuctionRound();
        },
      },
      // "extend" — add 10 seconds to running timer
      {
        phrase: "extend|add time|more time",
        cooldownMs: 1000,
        action: async () => {
          await extendCurrentTimer(10);
        },
      },
      // "end live" — end the entire stream
      {
        phrase: "end live|stop live|end stream",
        cooldownMs: 4000,
        action: async () => {
          setEndLiveOpen(true);
        },
      },
    ])],

  });
  // Keep `voiceListening` flag in sync for the existing badge UI
  useEffect(() => {
    setVoiceListening(voice.listening);
  }, [voice.listening]);

  // ─── Cloudflare Calls multi-guest video ───────────────────────────
  const [callJoined, setCallJoined] = useState(false);
  const [isCohostParticipant, setIsCohostParticipant] = useState(false);
  const requestPrivatePlayback = useServerFn(authorizePrivateFlexPlayback);
  const [privatePlayback, setPrivatePlayback] = useState<{ playbackUrl: string; expiresAtSeconds: number } | null>(null);
  const [privatePlaybackError, setPrivatePlaybackError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    setPrivatePlayback(null);
    setPrivatePlaybackError(null);
    if (!stream?.is_private || !user || (!isSeller && !isCohostParticipant)) return;
    const authorize = async () => {
      try {
        const result = await requestPrivatePlayback({ data: { streamId: id } });
        if (cancelled) return;
        setPrivatePlayback(result);
        setPrivatePlaybackError(null);
        refreshTimer = setTimeout(authorize, result.refreshAfterSeconds * 1000);
      } catch (error) {
        if (cancelled) return;
        setPrivatePlayback(null);
        setPrivatePlaybackError(error instanceof Error ? error.message : 'Private playback authorization failed.');
      }
    };
    void authorize();
    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  }, [id, requestPrivatePlayback, stream?.id, stream?.is_private, stream?.status, stream?.is_active, user?.id, isSeller, isCohostParticipant]);
  const authorizedHlsUrl = stream?.is_private ? privatePlayback?.playbackUrl ?? null : stream?.cf_playback_hls ?? null;
  useEffect(() => {
    if (!user || !stream || isSeller) {
      setIsCohostParticipant(false);
      return;
    }
    let cancelled = false;
    const checkParticipant = async () => {
      const { data, error } = await supabase
        .from("stream_collab_participants")
        .select("id")
        .eq("stream_id", id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      const accepted = !error && !!data;
      setIsCohostParticipant(accepted);
      if (!accepted) setCallJoined(false);
    };
    void checkParticipant();
    // Realtime DELETE is not guaranteed to reach a row that just lost access.
    // Revalidate so removal also tears down the existing peer promptly.
    const revalidate = setInterval(() => { void checkParticipant(); }, 10000);
    const ch = supabase
      .channel(`collab-self-${id}-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "stream_collab_participants",
          filter: `stream_id=eq.${id}`,
        },
        () => { void checkParticipant(); },
      )
      .subscribe();
    return () => {
      cancelled = true;
      clearInterval(revalidate);
      supabase.removeChannel(ch);
    };
  }, [user?.id, stream?.id, id, isSeller]);

  // Host publishes a lightweight studio preview to the co-host call so co-hosts
  // can see the host while the main studio canvas still drives the HLS feed.
  const hostCallsPreviewStream = useMemo(() => {
    if (!isSeller || !usingCompositor || !hostStudio.canvas) return null;
    return hostStudio.canvas.captureStream(15);
  }, [isSeller, usingCompositor, hostStudio.canvas]);
  useEffect(() => {
    return () => hostCallsPreviewStream?.getTracks().forEach((track) => track.stop());
  }, [hostCallsPreviewStream]);

  const callShouldRun =
    !!stream &&
    stream.status !== "ended" &&
    ((isSeller &&
      !usingObs &&
      (usingCompositor ? !!hostCallsPreviewStream : !!legacyHostStream || callJoined)) ||
      (isCohostParticipant && callJoined));

  // Pre-acquired media stream from the user-gesture "Join" click. Required so
  // mobile Safari/Chrome don't block getUserMedia inside the hook's useEffect.
  const [cohostPreStream, setCohostPreStream] = useState<MediaStream | null>(null);
  const cfCall = useCloudflareCalls({
    enabled: callShouldRun,
    streamId: stream?.id ?? null,
    userId: user?.id ?? null,
    username: profile?.username ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    publishOnly: isSeller && usingCompositor,
    preStream: isSeller
      ? usingCompositor
        ? hostCallsPreviewStream
        : legacyHostStream
      : cohostPreStream,
  });
  const cohostHostPreview = useMemo(
    () =>
      isCohostParticipant ? cfCall.remotes.find((r) => r.userId === stream?.seller_id) : undefined,
    [cfCall.remotes, isCohostParticipant, stream?.seller_id],
  );
  const [audioOn, setAudioOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  // Notify cohort on accept — they MUST tap the camera button to publish so
  // getUserMedia runs inside a user gesture (required by mobile Safari/Chrome).
  const cohostNotifiedRef = useRef(false);
  useEffect(() => {
    if (isCohostParticipant && !callJoined && !cohostNotifiedRef.current) {
      cohostNotifiedRef.current = true;
      toast.message("You're on as co-host — tap the camera button to go live", { duration: 8000 });
    }
    if (!isCohostParticipant) cohostNotifiedRef.current = false;
  }, [isCohostParticipant, callJoined]);
  const safety = useLivestreamSafety({
    stream,
    streamId: id,
    isSeller: !!isSeller,
    localStream: cfCall.localStream,
    videoRef,
    onAutoEnd: () => toast.message("Live auto-ended after extended inactivity"),
  });

  // Fire one-time host alert when the inactivity warning trips
  const inactivityNotifiedRef = useRef(false);
  useEffect(() => {
    if (!isSeller || !stream || !safety.inactiveWarning) return;
    if (inactivityNotifiedRef.current) return;
    inactivityNotifiedRef.current = true;
    (async () => {
      try {
        await supabase.from("chat_messages").insert({
          stream_id: id,
          username: "system",
          content: `⚠️ No activity detected. Tap "I'm still live" or the stream will auto-end in ${safety.tier.inactive_auto_end_minutes - safety.tier.inactive_warning_minutes} minutes.`,
          is_system: true,
        });
        await supabase.from("notifications").insert({
          user_id: stream.seller_id,
          type: "warning",
          body: "Your live stream is inactive — confirm you're still live to avoid auto-end.",
          link: `/live/${id}`,
        });
      } catch {}
    })();
  }, [isSeller, stream, safety.inactiveWarning, safety.tier, id]);
  useEffect(() => {
    if (!safety.inactiveWarning) inactivityNotifiedRef.current = false;
  }, [safety.inactiveWarning]);

  // Live fee preview: server-authoritative split processing + per-stream threshold.
  const previewFee = useServerFn(previewBuyerFee);
  const [bundleFee, setBundleFee] = useState<{
    itemCents: number;
    shippingCents: number;
    platformFee: number;
    buyerProcessingFee: number;
    sellerProcessingFee: number;
    processingFee: number;
    buyerTotal: number;
    taxCents: number;
    taxPending?: boolean;
    feeSplitMode: "buyer" | "split" | "seller_absorbed";
    nextItemIndex: number;
    threshold: number;
    bundleDiscountActive: boolean;
  } | null>(null);
  // The shipping the buyer will really be charged for the item on screen (the card rule for raw cards, the show's
  // own shipping for everything else), so the figures below add up to the charge.
  const [buyerCountry, setBuyerCountry] = useState<string>("US");
  const shownShipCents = liveShippingCents({ method: (stream as any)?.shipping_method, domestic: !buyerCountry || buyerCountry.toUpperCase() === "US", showCents: Math.round(Number(stream?.shipping_price || 0) * 100), category: stream?.category, title: stream?.current_item, bidCents: Math.round(Number(stream?.current_bid || 0) * 100) });
  // What the seller's shipping badge shows: the same figure the buyer is charged for the item on screen.
  const sellerShipUsd = liveShippingCents({ method: editShipMethod, showCents: Math.round(Number(editShipPrice || 0) * 100), category: stream?.category, title: stream?.current_item, bidCents: Math.round(Number(stream?.current_bid || 0) * 100) }) / 100;
  useEffect(() => {
    if (!id || isSeller) return;
    let cancelled = false;
    previewFee({
      data: {
        streamId: id,
        currentBidCents: Math.round(Number(stream?.current_bid || 0) * 100),
        shippingCents: shownShipCents,
      },
    }).then((r: any) => { if (!cancelled) setBundleFee(r); }).catch(() => {});
    return () => { cancelled = true; };
  }, [id, isSeller, previewFee, stream?.round_number, stream?.current_bid, shownShipCents]);


  // Viewer-mode: regular viewers receive cohost video (recvonly) so they see the
  // multi-guest tiles overlaid on the HLS broadcast — no mic/cam permission required.
  // In compositor mode, cohosts are already baked into the HLS feed, so regular
  // viewers must not open invisible Calls sessions or they can hit stale 410s.
  // A show playing over WebRTC is a browser broadcast: every camera, co-hosts included, is already inside that
  // picture, so a plain viewer opens no second video connection (it only cost battery and data).
  const viewerCall = useCloudflareCalls({
    enabled:
      // Signed-out viewers cannot open a co-host video connection (it needs an account), so they do not try.
      !!user && !!stream && stream.status !== "ended" && !isSeller && (!isCohostParticipant || !callJoined) && (liveSource !== "webrtc" || isCohostParticipant),
    streamId: stream?.id ?? null,
    userId: user?.id ?? null,
    username: profile?.username ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    viewerMode: true,
  });
  const viewerHostPreview = useMemo(
    () => viewerCall.remotes.find((r) => r.userId === stream?.seller_id),
    [viewerCall.remotes, stream?.seller_id],
  );
  const hostRealtimeStagePreview = isCohostParticipant
    ? (cohostHostPreview ?? viewerHostPreview)
    : viewerHostPreview;
  const shouldUseRealtimeStagePreview =
    !isSeller &&
    !!hostRealtimeStagePreview &&
    !stream?.cf_playback_hls;
  const viewerOverlayRemotes = shouldUseRealtimeStagePreview
    ? viewerCall.remotes.filter((r) => r.userId !== stream?.seller_id)
    : viewerCall.remotes;

  // Host-side receive-only subscription so the host can SEE and HEAR cohosts
  // even when the multi-cam compositor owns local camera capture (which
  // disables the host's publishing cfCall above).
  const hostViewerCall = useCloudflareCalls({
    enabled: !!stream && stream.status !== "ended" && !!isSeller && (usingCompositor || usingObs),
    streamId: stream?.id ?? null,
    userId: user?.id ?? null,
    username: profile?.username ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    viewerMode: true,
  });

  // Pipe cohost remote streams into the host's studio canvas so the
  // broadcast (HLS) actually contains host + cohost cameras side-by-side.
  // The CoHostStage overlay still renders them locally for the host's UI.
  const cohostStudioIdsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!isSeller || !usingCompositor) return;
    const map = cohostStudioIdsRef.current;
    const currentUserIds = new Set(hostViewerCall.remotes.map((r) => r.userId));

    for (const r of hostViewerCall.remotes) {
      if (map.has(r.userId)) continue;
      try {
        const sid = hostStudio.addExternalStream(r.stream, `@${r.username}`, "camera", {
          ownsStream: false,
          stableKey: `cohost:${r.userId}`,
        });
        map.set(r.userId, sid);
      } catch (e) {
        console.error("[live] failed to add cohost to canvas", e);
      }
    }

    for (const [uid, sid] of Array.from(map.entries())) {
      if (!currentUserIds.has(uid)) {
        try {
          hostStudio.removeSource(sid);
        } catch {}
        map.delete(uid);
      }
    }
  }, [
    isSeller,
    usingCompositor,
    hostViewerCall.remotes,
    hostStudio.addExternalStream,
    hostStudio.removeSource,
  ]);

  useEffect(() => {
    if (usingCompositor) return;
    return () => {
      const map = cohostStudioIdsRef.current;
      for (const sid of map.values()) {
        try {
          hostStudio.removeSource(sid);
        } catch {}
      }
      map.clear();
    };
  }, [usingCompositor, hostStudio.removeSource]);

  useEffect(() => {
    if (!isSeller || !usingCompositor || !user?.id || hostStudio.sources.length === 0) return;
    const timer = window.setTimeout(() => {
      // What buyers can pick from: where each camera is really drawn in the combined picture right now, under the
      // name the seller gave it. Device names and device identifiers are never published.
      const drawn = stageRects({
        scene: hostStudio.scene,
        visibleIds: hostStudio.sources.filter((source) => source.visible).map((source) => source.id),
        activeId: hostStudio.activeId,
        expandedId: hostStudio.expandedId,
        layouts: hostStudio.layouts,
      });
      let cameraNumber = 0;
      const rows = hostStudio.sources.map((source) => {
        const layout = drawn[source.id] ?? { x: 0, y: 0, w: 1, h: 1, z: 0 };
        const cohostId = source.deviceId?.startsWith("cohost:") ? source.deviceId.slice(7) : null;
        const kind = cohostId ? "cohost" : source.kind === "screen" ? "screen" : source.kind === "phone" ? "phone" : "camera";
        if (kind === "camera" || kind === "phone") cameraNumber += 1;
        return {
          stream_id: id,
          source_key: cohostId ? `cohost:${cohostId}` : source.id,
          tile_user_id: cohostId || user.id,
          source_type: kind,
          label: publicCameraName(source.label, Math.max(1, cameraNumber), kind === "screen" ? "screen" : kind === "cohost" ? "cohost" : "camera"),
          x: layout.x,
          y: layout.y,
          w: layout.w,
          h: layout.h,
          z: layout.z,
          object_fit: source.fit,
          zoom: 1,
          hidden: !source.visible || !drawn[source.id],
          updated_at: new Date().toISOString(),
          updated_by: user.id,
        };
      });
      const keep = new Set(rows.map((row) => row.source_key));
      (supabase.from("live_stage_layouts") as any)
        .upsert(rows, { onConflict: "stream_id,source_key" })
        .then(async ({ error }: any) => {
          if (error) { console.error("[live] stage layout sync failed", error); return; }
          // Rows for cameras that are gone (and rows an older page keyed by device) are removed.
          const { data: saved } = await (supabase.from("live_stage_layouts") as any).select("source_key").eq("stream_id", id);
          const stale = ((saved ?? []) as { source_key: string }[]).map((row) => row.source_key).filter((k) => !keep.has(k));
          if (stale.length) await (supabase.from("live_stage_layouts") as any).delete().eq("stream_id", id).in("source_key", stale);
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isSeller, usingCompositor, user?.id, id, hostStudio.sources, hostStudio.layouts, hostStudio.scene, hostStudio.activeId, hostStudio.expandedId]);

  // Auto-hide system notifications after 5s
  useEffect(() => {
    const sysMsgs = messages.filter((m) => m.is_system && !hiddenSysIds.has(m.id));
    const timers = sysMsgs.map((m) => {
      const age = Date.now() - new Date(m.created_at).getTime();
      const remain = Math.max(0, 5000 - age);
      return setTimeout(() => {
        setHiddenSysIds((s) => new Set(s).add(m.id));
      }, remain);
    });
    return () => timers.forEach(clearTimeout);
  }, [messages]);

  async function sendMsg(
    content: string,
    isSystem = false,
    opts: {
      isAnnouncement?: boolean;
      isHype?: boolean;
      usernameOverride?: string;
      audience?: "public" | "mods_only" | "host_mods";
    } = {},
  ) {
    if (!profile && !isSystem) { requireAuth("chat"); return; }
    if (!isSystem && needsAcceptance)
      return toast.error("Accept the required agreements before chatting");
    if (!content.trim()) return;
    if (!isSystem && !confirmOffPlatform(content)) return;
    const row = {
      stream_id: id,
      user_id: profile?.id || user?.id,
      username: opts.usernameOverride || (isSystem ? "AI" : profile?.username || "guest"),
      content,
      is_system: isSystem,
      is_announcement: !!opts.isAnnouncement,
      is_hype: !!opts.isHype,
      audience: opts.audience || "public",
    };
    // A member's own public comment may carry a reply target or a photo, and tells people who were replied to or mentioned.
    const ownComment = !isSystem && !opts.isAnnouncement && !opts.isHype && row.audience === "public";
    const draft = ownComment ? chatExtras.takeDraft() : { reply_to_id: null, image_path: null };
    const commentId = crypto.randomUUID();
    let res = await supabase.from("chat_messages").insert({ id: commentId, ...row, ...(draft.reply_to_id ? { reply_to_id: draft.reply_to_id } : {}), ...(draft.image_path ? { image_path: draft.image_path } : {}) } as any);
    if (res.error && isMissingSchema(res.error)) res = await supabase.from("chat_messages").insert(row as any);
    else if (res.error && !isSystem) toast.error(res.error.message);
    else if (!res.error && ownComment && (draft.reply_to_id || content.includes("@"))) chatExtras.announce(commentId);
    // Show it now from a fresh authorized read; never wait for the live-update channel to deliver the sender's own message.
    if (!res.error) { chatAtBottom.current[row.audience === "public" ? "public" : "team"] = true; void refreshAudienceChat.current(); }
    if (!isSystem) safety.touch("chat");
  }

  // 🆕 Compute who is currently muted/banned in chat (latest action wins per user)
  const chatBlockSet = useMemo(() => {
    const latest: Record<string, any> = {};
    for (const a of [...chatActions].sort(
      (x, y) => +new Date(x.created_at) - +new Date(y.created_at),
    )) {
      latest[a.target_user_id] = a;
    }
    const blocked = new Set<string>();
    for (const [uid, a] of Object.entries(latest)) {
      if (a.action === "ban" || a.action === "mute") blocked.add(uid);
      if (a.action === "timeout" && a.expires_at && +new Date(a.expires_at) > Date.now())
        blocked.add(uid);
      if (a.action === "unmute" || a.action === "unban") blocked.delete(uid);
    }
    return blocked;
  }, [chatActions]);
  const meBlocked = !!user && chatBlockSet.has(user.id);
  // Combined: mod-mute OR host-ban-from-this-live (computed below after streamBannedIds is set)

  // 🆕 Personal blocks (this viewer mutes another user) + Stream bans (host bans user from this live)
  const [myBlockedIds, setMyBlockedIds] = useState<Set<string>>(new Set());
  const [streamBannedIds, setStreamBannedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!user) {
      setMyBlockedIds(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("user_blocks")
        .select("blocked_id")
        .eq("blocker_id", user.id);
      if (!cancelled) setMyBlockedIds(new Set((data || []).map((r: any) => r.blocked_id)));
    })();
    const ch = supabase
      .channel(`user-blocks-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "user_blocks", filter: `blocker_id=eq.${user.id}` },
        () => {
          supabase
            .from("user_blocks")
            .select("blocked_id")
            .eq("blocker_id", user.id)
            .then(({ data }) =>
              setMyBlockedIds(new Set((data || []).map((r: any) => r.blocked_id))),
            );
        },
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
  }, [user]);
  // Removal records for this show. They are read again whenever an action arrives or the room is told something
  // changed; a failed read keeps what is on screen.
  useEffect(() => {
    let cancelled = false;
    supabase.from("stream_user_bans").select("banned_user_id").eq("stream_id", id).then(({ data, error }) => {
      if (!cancelled && !error) setStreamBannedIds(new Set((data || []).map((r: any) => r.banned_user_id)));
    });
    return () => { cancelled = true; };
  }, [id, user?.id, chatActions.length, removalTick]);
  const meStreamBanned = !!user && streamBannedIds.has(user.id);
  const meBlockedOrBanned = meBlocked || meStreamBanned;
  // Removed from THIS show by the host or a moderator: the room is covered and nothing in it can be used.
  // The latest recorded action decides, so being let back in clears it at once. Never applies to the host.
  const myRestriction = liveRestriction(chatActions, user?.id, Date.now());
  const meRemoved = !!user && stream?.seller_id !== user.id && (myRestriction === "removed" || (meStreamBanned && !chatActions.some((a) => a.target_user_id === user.id && a.action === "unban")));
  const wasRemoved = useRef(false);
  useEffect(() => {
    if (meRemoved && !wasRemoved.current) { setAudioUnmuted(false); toast.error(REMOVED_TITLE); }
    if (!meRemoved && wasRemoved.current) toast.success("The host let you back into this live.");
    wasRemoved.current = meRemoved;
  }, [meRemoved]);

  // 🆕 Perf: pre-compute the visible chat list once per render instead of
  // re-filtering inside JSX on every paint. Cap to the last 80 messages so
  // long live sessions don't render hundreds of DOM nodes on mobile.
  const modUserIdSet = useMemo(
    () => new Set(mods.map((mm: any) => mm.mod_user_id)),
    [mods],
  );
  const isMobileViewport = useIsMobile();
  // Public and Private Team chat are two separate lists. Private rows only ever reach this page for the host and
  // this show's moderators (the database refuses them to everyone else); the split below is presentation.
  const shownChatMessages = useMemo(() => messages.slice(-200).filter((m) => {
    if (m.is_system || m.is_announcement) return false;
    // Join notices an older version of this page saved under a viewer's account are not that member's words.
    if (typeof m.content === "string" && /^👋 @\S+ has joined the live$/.test(m.content)) return false;
    if (m.deleted_at || chatExtras.removed.has(m.id)) return false;
    if (m.user_id && myBlockedIds.has(m.user_id)) return false;
    if (m.user_id && streamBannedIds.has(m.user_id) && !isStaff) return false;
    if (isStaff && hideModsChat && m.user_id && modUserIdSet.has(m.user_id)) return false;
    return true;
  }), [messages, myBlockedIds, streamBannedIds, isStaff, hideModsChat, modUserIdSet, chatExtras.removed]);
  const publicChatMessages = useMemo(() => shownChatMessages.filter((m) => ((m as any).audience || "public") === "public"), [shownChatMessages]);
  // Join and leave notices sit between the messages by time. They exist on this screen only.
  activityExcludedRef.current = new Set([...myBlockedIds, ...streamBannedIds]);
  const publicChatRows = useMemo(() => {
    if (hideActivity || activityNotices.length === 0) return publicChatMessages;
    const rows = [...publicChatMessages, ...activityNotices.map((n) => ({ id: n.id, is_activity: true, content: n.text, kind: n.kind, members: n.members, created_at: new Date(n.at).toISOString() }))];
    return rows.sort((x: any, y: any) => String(x.created_at).localeCompare(String(y.created_at)));
  }, [publicChatMessages, activityNotices, hideActivity]);
  // "@" suggestions: people in this show first, then people the member follows, then everyone else.
  const liveMentionPeople = useMemo(() => {
    const people = new Map<string, MentionPerson>();
    for (const v of liveViewers) people.set(v.user_id, { id: v.user_id, username: v.username, avatar_url: v.avatar_url });
    for (const m of publicChatMessages.slice(-80)) if (m.user_id && m.username && !(m as any).is_system && !people.has(m.user_id)) people.set(m.user_id, { id: m.user_id, username: m.username });
    return [...people.values()];
  }, [liveViewers, publicChatMessages]);
  const mentionSuggestions = useMemo(() => {
    const tag = tagOpen ? mentionQuery(input) : null;
    if (tag === null) return [];
    return rankMentions(tag, { live: liveMentionPeople, following: followingForTags, members: tagResults as MentionPerson[] }, { selfId: user?.id, hidden: new Set([...myBlockedIds, ...streamBannedIds]) });
  }, [tagOpen, input, liveMentionPeople, followingForTags, tagResults, user?.id, myBlockedIds, streamBannedIds]);

  const teamChatMessages = useMemo(() => mergeLiveTeamMessages(isStaff, shownChatMessages.filter((m) => ((m as any).audience || "public") !== "public"), modChat), [shownChatMessages, modChat, isStaff]);

  // The phone chat sits directly above the controls, whatever their height (host controls are much taller than a
  // buyer's bid button), so it can never cover them.
  const bottomPanelRef = useRef<HTMLDivElement>(null);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(128);
  const dashboardRef = useRef<HTMLDivElement>(null);
  const [dashboardHeight, setDashboardHeight] = useState(0);
  useEffect(() => {
    const panel = dashboardRef.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const measure = () => setDashboardHeight(Math.ceil(panel.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [stream?.id, isSeller]);
  useEffect(() => {
    const panel = bottomPanelRef.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setBottomPanelHeight(Math.round(panel.getBoundingClientRect().height)));
    observer.observe(panel);
    return () => observer.disconnect();
  }, [stream?.id]);

  // ── Buyer view: dedicated sections (video, chat, auction) instead of controls floating over the picture ──
  const buyerSections = !isSeller && !!stream && stream.mode !== "show_off";
  const [viewerFull, setViewerFull] = useState(false);
  const sectioned = buyerSections && !viewerFull;
  const [feeDetailsOpen, setFeeDetailsOpen] = useState(false);
  const [stageRows, setStageRows] = useState<any[]>([]);
  useEffect(() => {
    if (!id || isSeller) { setStageRows([]); return; }
    let cancelled = false;
    const load = () => (supabase.from("live_stage_layouts") as any).select("source_key,label,source_type,x,y,w,h,z,hidden").eq("stream_id", id)
      .then(({ data }: any) => { if (!cancelled && data) setStageRows(data); });
    load();
    const ch = supabase.channel(`buyer-cameras-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "live_stage_layouts", filter: `stream_id=eq.${id}` }, () => { load(); })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [id, isSeller]);
  // The cameras this buyer can enlarge. The choice lives on this screen only: nothing is sent to the seller,
  // the broadcast or other viewers, and the same single video connection keeps playing (sound included).
  const viewerCameras = useMemo(() => cameraTiles(stageRows), [stageRows]);
  // This buyer's own view (which camera, side by side or a small second window, zoom, pin). It is kept for the
  // tab, so a rotation, a refresh or a reconnection brings it back; a pinned camera is also kept for a later visit.
  const [rawView, setRawView] = useState<ViewerView>(SELLER_VIEW);
  const [viewPanelOpen, setViewPanelOpen] = useState(false);
  const view = useMemo(() => sanitizeView(rawView, viewerCameras), [rawView, viewerCameras]);
  const viewKey = `pb:live:view:${id}`;
  useEffect(() => {
    if (isSeller) return;
    try {
      const saved = window.sessionStorage.getItem(viewKey) ?? window.localStorage.getItem(viewKey);
      // The camera choice comes back; zoom and its position always start again centred when a buyer joins.
      if (saved) setRawView({ ...SELLER_VIEW, ...JSON.parse(saved), zoom: 1, panX: 0, panY: 0 });
    } catch { /* nothing saved */ }
  }, [viewKey, isSeller]);
  const setView = (next: ViewerView) => {
    const clean = { ...next, zoom: clampZoom(next.zoom), ...(next.zoom <= 1 ? { panX: 0, panY: 0 } : {}) };
    setRawView(clean);
    try {
      window.sessionStorage.setItem(viewKey, JSON.stringify(clean));
      if (clean.pinned && clean.main) window.localStorage.setItem(viewKey, JSON.stringify({ ...clean, zoom: 1, panX: 0, panY: 0 })); else window.localStorage.removeItem(viewKey);
    } catch { /* private browsing */ }
  };
  const resetView = () => setView(SELLER_VIEW);
  const setFocusKey = (key: string | null) => setView(key ? { ...view, zoom: 1, panX: 0, panY: 0, mode: view.mode === "seller" ? "single" : view.mode, main: key, second: view.second === key ? view.main : view.second } : { ...view, zoom: 1, panX: 0, panY: 0, mode: "seller", main: null, second: null, pinned: false });
  const focusTile = view.mode === "seller" ? null : viewerCameras.find((t) => t.key === view.main) ?? null;
  const secondTile = view.mode === "split" || view.mode === "pip" ? viewerCameras.find((t) => t.key === view.second) ?? null : null;
  const videoAreaRef = useRef<HTMLDivElement>(null);
  // The room's own frame: it sits inside the status bar, camera cutout and system navigation, so every section is
  // sized from this frame instead of the whole screen.
  const roomRef = useRef<HTMLDivElement>(null);
  const [videoArea, setVideoArea] = useState({ w: 0, h: 0 });
  const [pictureSize, setPictureSize] = useState({ w: 1280, h: 720 });
  const [viewportH, setViewportH] = useState(800);
  const [viewportW, setViewportW] = useState(1280);
  const [chatWidthPref, setChatWidthPref] = useState<number | null>(null);
  const chatChosenRef = useRef(false);
  const chooseChatMode = (mode: ChatMode) => { chatChosenRef.current = true; setChatMode(mode); try { window.localStorage.setItem("pb:live:chat-mode", mode); } catch { /* private browsing */ } };
  const toggleChat = () => chooseChatMode(showChat ? "hidden" : defaultChatMode(roomDevice(window.innerWidth, window.innerHeight)));
  useEffect(() => {
    // Phones start with the compact chat; a size the viewer picked earlier is kept, also across rotation.
    let saved: string | null = null, width: string | null = null;
    try { saved = window.localStorage.getItem("pb:live:chat-mode"); width = window.localStorage.getItem("pb:live:chat-width"); } catch { /* private browsing */ }
    const here = roomDevice(window.innerWidth, window.innerHeight);
    if (isChatMode(saved)) { chatChosenRef.current = true; setChatMode(saved); } else setChatMode(defaultChatMode(here));
    if (width && Number(width) > 0) setChatWidthPref(Number(width));
    if (here === "phone") setCompanionNoteOpen(false);
  }, []);
  useEffect(() => { if (chatWidthPref) { try { window.localStorage.setItem("pb:live:chat-width", String(chatWidthPref)); } catch { /* private browsing */ } } }, [chatWidthPref]);
  useEffect(() => {
    const measure = () => {
      const room = roomRef.current;
      setViewportH(room && room.clientHeight > 0 ? room.clientHeight : window.innerHeight);
      setViewportW(room && room.clientWidth > 0 ? room.clientWidth : window.innerWidth);
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const room = roomRef.current;
    const observer = room && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (room && observer) observer.observe(room);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("orientationchange", measure); observer?.disconnect(); };
  }, [!!stream]);
  useEffect(() => {
    const el = videoAreaRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => { const r = el.getBoundingClientRect(); setVideoArea({ w: r.width, h: r.height }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stream?.id]);
  useEffect(() => {
    if (isSeller) return;
    const read = () => {
      const v = videoAreaRef.current?.querySelector<HTMLVideoElement>("video:not(.hidden)");
      if (v && v.videoWidth > 0 && v.videoHeight > 0) setPictureSize((cur) => (cur.w === v.videoWidth && cur.h === v.videoHeight ? cur : { w: v.videoWidth, h: v.videoHeight }));
    };
    read();
    const timer = window.setInterval(read, 1500);
    return () => window.clearInterval(timer);
  }, [viewerCameras.length, isSeller]);
  const focusStyle = focusTile && videoArea.w > 0
    ? (() => { const t = focusTransform(mainArea(videoArea, secondTile ? view.mode : "single"), pictureSize, focusTile); return { objectFit: "contain" as const, transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})`, transformOrigin: "0 0", transition: "transform 220ms ease" }; })()
    : null;
  // Fill on a browser broadcast enlarges the picture only as far as every camera of the seller stays whole, centred
  // on those cameras, so a camera the seller placed at one side is never cut off on an upright phone. Outside
  // encoders (HLS) keep their own automatic crop.
  const fillStyle = !isSeller && !focusTile && cameraFit === "fill" && liveSource !== "hls" && videoArea.w > 0 && needsCameraSafeFill(stageRows)
    ? (() => { const t = fillTransform(videoArea, pictureSize, contentRect(stageRows)); return { objectFit: "contain" as const, transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})`, transformOrigin: "0 0", transition: "transform 220ms ease" }; })()
    : null;
  // Zoom enlarges the whole video inside its own box (the box clips it), so it can never reach the chat or the controls.
  const zoomed = !isSeller && view.zoom > 1 ? zoomTransform(videoArea, view.zoom, view.panX, view.panY) : null;
  const zoomStyle: React.CSSProperties | undefined = zoomed ? { transform: `translate(${zoomed.x}px, ${zoomed.y}px) scale(${zoomed.scale})`, transformOrigin: "0 0" } : undefined;
  const panDragRef = useRef(false);
  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!zoomed || e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, panX: zoomed.panX, panY: zoomed.panY };
    panDragRef.current = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) > 4) panDragRef.current = true;
      setRawView((cur) => ({ ...cur, panX: start.panX + ev.clientX - start.x, panY: start.panY + ev.clientY - start.y }));
    };
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  const getViewerVideo = useCallback(() => videoAreaRef.current?.querySelector<HTMLVideoElement>("video:not(.hidden)") ?? null, []);
  // Phone: the chat has its own strip between the video and the auction controls; the video never gets less than
  // about a third of the screen.
  // The chat is a real, readable panel: about a third of the screen, or about half when the viewer enlarges it.
  // The picture always keeps at least a quarter of the screen.
  // Every part of the room has its own box, worked out in liveRoomLayout: the video, the chat (a strip under the
  // video on phones and upright tablets, a column beside it otherwise), the auction controls and the seller tools.
  // Sellers get the same boxes as buyers; only full-screen video and Flex rooms put the picture behind the controls.
  const hostSections = !!isSeller && !!stream && stream.mode !== "show_off";
  const [toolsOpen, setToolsOpen] = useState(false);
  const flexBoxed = stream?.mode === "show_off" && !flexImmersive;
  const boxed = sectioned || hostSections || flexBoxed;
  const [flexFiltersOpen, setFlexFiltersOpen] = useState(false);
  const [flexSoundRequest, setFlexSoundRequest] = useState(0);
  const device = roomDevice(viewportW, viewportH);
  const stacked = stackedRoom(device);
  const mobileHost = hostSections && (device === "phone" || device === "phone-landscape");
  const hostTools = (isStaff || !!isSeller) && device === "phone";
  const requestedChatStripH = boxed ? chatStripHeight({ mode: chatMode, device, viewportH, panelH: bottomPanelHeight }) : 0;
  const chatStripH = requestedChatStripH;
  const sideOn = !stacked && (showChat || hostSections || (flexBoxed && isSeller)) && !(buyerSections && viewerFull) && !(stream?.mode === "show_off" && flexImmersive);
  const sideW = sideOn ? sideWidth({ mode: showChat ? chatMode : "expanded", device, viewportW, preferred: chatWidthPref }) : 0;
  // The picture of a Flex room gets its own box (beside the chat, above the controls) for the host and for viewers,
  // so no panel covers part of a camera; only "full screen" puts the picture behind the controls.
  const videoBoxStyle: React.CSSProperties = flexBoxed
    ? flexVideoInsets({ stacked, side: sideW, panelH: bottomPanelHeight, device, viewportH, strip: chatStripH })
    : videoInsets({ boxed, stacked, side: sideW, strip: chatStripH, panelH: bottomPanelHeight });
  const dragChatWidth = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => setChatWidthPref(Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, window.innerWidth - ev.clientX))));
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  function pickCameraAt(e: React.MouseEvent<HTMLDivElement>) {
    if (panDragRef.current) { panDragRef.current = false; return; }
    if (isSeller || focusTile || zoomed || viewerCameras.length === 0 || cameraFit !== "fit") return;
    const box = e.currentTarget.getBoundingClientRect();
    const point = pointInPicture({ w: box.width, h: box.height }, pictureSize, e.clientX - box.left, e.clientY - box.top);
    const tile = point ? cameraAt(viewerCameras, point.x, point.y) : null;
    if (tile) setFocusKey(tile.key);
  }
  async function togglePictureInPicture() {
    const v: any = hlsVideoRef.current ?? videoAreaRef.current?.querySelector("video:not(.hidden)");
    if (!v) return;
    try {
      const doc: any = document;
      if (doc.pictureInPictureElement) await doc.exitPictureInPicture();
      else if (v.requestPictureInPicture) await v.requestPictureInPicture();
      else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode(v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      else toast.message("Picture-in-picture is not available in this browser.");
    } catch { toast.message("Picture-in-picture could not start. Start the video first, then try again."); }
  }

  // Each tab keeps its own place, its own unread count and follows new messages only while the reader is at the bottom.
  const [chatTab, setChatTab] = useState<"public" | "team">("public");
  const activeChatTab: "public" | "team" = chatTab === "team" && isStaff ? "team" : "public";
  const teamScrollRef = useRef<HTMLDivElement>(null);
  const chatDockPublicRef = useRef<HTMLDivElement>(null);
  const chatDockTeamRef = useRef<HTMLDivElement>(null);
  const chatAtBottom = useRef({ public: true, team: true });
  const [chatSeen, setChatSeen] = useState<{ public: string; team: string }>({ public: "", team: "" });
  const chatBoxes = (tab: "public" | "team") => (tab === "public" ? [chatScrollRef.current, chatDockPublicRef.current] : [teamScrollRef.current, chatDockTeamRef.current]);
  const newestAt = (rows: any[]) => String(rows[rows.length - 1]?.created_at ?? "");
  const unreadSince = (rows: any[], seen: string) => rows.filter((m) => String(m.created_at) > seen && m.user_id !== user?.id).length;
  const publicUnread = unreadSince(publicChatRows, chatSeen.public);
  const teamUnread = unreadSince(teamChatMessages, chatSeen.team);
  const chatNewBelow = activeChatTab === "public" ? publicUnread : teamUnread;
  const markChatSeen = (tab: "public" | "team") => {
    const at = newestAt(tab === "public" ? publicChatRows : teamChatMessages);
    setChatSeen((seen) => (seen[tab] >= at ? seen : { ...seen, [tab]: at }));
  };
  const scrollChatToEnd = (tab: "public" | "team") => { for (const box of chatBoxes(tab)) if (box) box.scrollTop = box.scrollHeight; };
  function onChatScroll(e: React.UIEvent<HTMLDivElement>) {
    const box = e.currentTarget;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
    chatAtBottom.current[activeChatTab] = atBottom;
    if (atBottom) markChatSeen(activeChatTab);
  }
  function jumpChatToLatest() { chatAtBottom.current[activeChatTab] = true; scrollChatToEnd(activeChatTab); markChatSeen(activeChatTab); }
  function switchChatTab(tab: "public" | "team") {
    setChatTab(tab);
    setChatAudience(tab === "team" ? "host_mods" : "public");
  }
  // Losing team access (assignment removed) returns the page to Public at once.
  useEffect(() => { if (!isStaff && chatTab === "team") { setChatTab("public"); setChatAudience("public"); } }, [isStaff, chatTab]);
  useEffect(() => {
    if (chatAtBottom.current[activeChatTab]) { scrollChatToEnd(activeChatTab); markChatSeen(activeChatTab); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicChatRows, teamChatMessages, activeChatTab, stacked, sideOn, showChat]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (meRemoved) return toast.error(REMOVED_TITLE);
    if (meBlockedOrBanned) return toast.error("You can't chat right now (muted by a moderator)");
    // 🆕 Slow-mode (host & mods bypass)
    const slow = Math.max(0, Number((stream as any)?.chat_slow_mode_sec || 0));
    if (slow > 0 && !isSeller && !isMod) {
      const since = Date.now() - lastChatTsRef.current;
      if (since < slow * 1000) {
        const wait = Math.ceil((slow * 1000 - since) / 1000);
        return toast.error(`Slow mode: wait ${wait}s before chatting again`);
      }
    }
    await sendMsg(input.trim() || (chatExtras.photo && chatAudience === "public" ? "📷 Photo" : ""), false, { audience: chatAudience });
    lastChatTsRef.current = Date.now();
    setInput("");
  }

  // 🆕 Buyer readiness — must have completed shipping profile to bid/buy
  const [buyerReady, setBuyerReady] = useState(false);
  const [sellerCountry, setSellerCountry] = useState<string>("US");
  useEffect(() => {
    if (!user) {
      setBuyerReady(false);
      return;
    }
    let cancelled = false;
    supabase
      .from("profiles")
      .select("full_name,address_line1,address_city,address_zip,address_country,buyer_verified")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const ok = !!(
          data.full_name &&
          data.address_line1 &&
          data.address_city &&
          data.address_zip
        );
        setBuyerReady(ok || !!data.buyer_verified);
        setBuyerCountry(((data.address_country as string) || "US").toUpperCase());
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Fetch seller country once stream loads
  useEffect(() => {
    if (!stream?.seller_id) return;
    (supabase.rpc as any)("seller_country", { _seller_id: stream.seller_id }).then(
      ({ data }: any) => setSellerCountry(((data as string) || "US").toUpperCase()),
    );
  }, [stream?.seller_id]);

  // International acknowledgement gate (per-stream)
  const intlAck = useIntlAck(`live-${id}`, buyerCountry, sellerCountry);
  const intlBlocked =
    intlAck.isIntl &&
    ((Array.isArray((stream as any)?.blocked_countries) &&
      (stream as any).blocked_countries
        .map((c: string) => c.toUpperCase())
        .includes(buyerCountry)) ||
      (stream && (stream as any).ships_internationally === false));

  const { requireAuth } = useAuthGate();
  const cardGate = useRequireCardOnFile();
  const smartCheckout = useLiveSmartCheckout(id, user?.id, !!isSeller);
  function requireBuyerReady(action = "continue"): boolean {
    if (!requireAuth(action)) return false;
    if (!user || !profile) return false;
    if (needsAcceptance) {
      toast.error("Accept the required agreements before interacting");
      return false;
    }
    if (!buyerReady) {
      toast.error("Complete your shipping profile first");
      nav({ to: "/profile" });
      return false;
    }
    if (intlBlocked) {
      toast.error(`Seller doesn't ship internationally to ${buyerCountry}`);
      return false;
    }
    return true;
  }

  // 🆕 If there's an unpaid order in THIS stream, pop FixPaymentModal inline
  // (instead of routing the buyer away). Returns true when the modal was
  // opened — callers should bail out so the action doesn't proceed.
  async function openStreamFixPaymentIfNeeded(): Promise<boolean> {
    if (!user || !id) return false;
    if (unpaidOrders <= 0) return false;
    const { data } = await supabase
      .from("orders")
      .select("id,title,amount,stream_id,payment_status")
      .eq("buyer_id", user.id)
      .eq("stream_id", id)
      .in("payment_status", ["failed", "awaiting_payment"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return false;
    setFailedOrder({
      id: (data as any).id,
      title: (data as any).title,
      amount: Number((data as any).amount),
      stream_id: (data as any).stream_id,
    });
    setFixPaymentOpen(true);
    toast.error("Fix your payment to keep bidding in this stream");
    return true;
  }

  // 🆕 Anti-snipe: bid in final 3s → +3s. After 3 extensions → SUDDEN DEATH:
  // the very next bid wins instantly. Different (and more savage) than Whatnot.
  async function placeBidAmount(amount: number) {
    if (!requireBuyerReady("bid")) return;
    // Phase 2 hard gate — every bid requires a card on file.
    if (!cardGate.requireCard()) return;
    if (smartCheckout.blockForConsent()) return;
    if (!user || !profile) return;
    if (isSeller) return;
    if (await openStreamFixPaymentIfNeeded()) return;
    if (meBlockedOrBanned) return toast.error(meRemoved ? REMOVED_TITLE : "You're muted in this live");
    if (stream.status !== "live") return toast.error("Auction ended");
    if (!auctionLive) return toast.error("Auction not running");
    const cur = Number(stream.current_bid || 0);
    if (amount <= cur) return toast.error(`Bid must be > $${cur}`);
    // Hard guard against rapid double-taps placing two bids at the same amount.
    if (bidInFlightRef.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return toast.error("You're offline — bid not sent");
    }
    bidInFlightRef.current = true;
    // Safety release in case anything below throws before the finally below runs.
    const releaseTimer = setTimeout(() => { bidInFlightRef.current = false; }, 4000);
    const prevBidder = stream.current_bidder_id;

    intlAck.gate(async () => {
      // Atomic server-side bid: locks the row, enforces min increment, applies
      // anti-snipe / sudden-death, writes bid history + audit log.
      try {
      const { data: bidRes, error } = await supabase.rpc("place_live_bid" as any, {
        _stream_id: id,
        _amount: amount,
      });
      if (error) {
        if (isMissingStreamKeySchemaError(error.message)) {
          console.warn("Missing stream key", error);
          return toast.error("Could not place bid. Please try again.");
        }
        return toast.error(error.message);
      }
      setStream((prev: any) =>
        prev ? { ...prev, current_bid: amount, current_bidder_id: user.id } : prev,
      );
      playSfx("bid");
      recordPolicyAcceptance({ data: { context: "bid", streamId: id, metadata: { amount } } }).catch(() => {});
      // 🆕 Gamification: combo streak + XP + daily quest. Server-validated;
      // RPCs throttle/reset, so spam-clicking can't farm progression.
      bumpCombo(id)
        .then((r) => {
          if (r) setComboCount(r.combo_count);
        })
        .catch(() => {});
      // XP + daily quest progress are granted by the database when the bid is recorded.
      const extended = !!(bidRes as any)?.extended;
      const suddenDeathWin = !!(bidRes as any)?.sudden_death_win;
      const exts = Number(stream.snipe_extends || 0);
      safety.touch("auction_bid");

      if (extended) {
        endedRef.current = false;
        snapshotRef.current = false;
        const willArm = exts + 1 >= 3;
        await sendMsg(
          willArm
            ? `💀 SUDDEN DEATH ARMED — next bid INSTANTLY wins! (@${profile.username} forced it)`
            : `⚡ OVERTIME +3s — @${profile.username} struck in the final 3s! (${exts + 1}/3)`,
          true,
        );
      }
      if (suddenDeathWin) {
        endedRef.current = false;
        snapshotRef.current = false;
        await sendMsg(`💥 SUDDEN-DEATH WIN — @${profile.username} took it for $${amount}!`, true);
      }
      await sendMsg(`💎 ${profile.username} bid $${amount}`, true);
      // Seller and the outbid member are told by the server, which re-reads the show's real top bid.
      void notifyActivity({ data: { event: "live_bid", streamId: id, ...(prevBidder && prevBidder !== user.id ? { previousBidderId: prevBidder } : {}) } }).catch(() => {});
      // Notify the new top bidder they're winning
      supabase.from("notifications").insert({
        user_id: user.id,
        type: "offer",
        body: `🥇 You're winning "${stream.current_item || stream.title}" at $${amount}`,
        link: `/live/${id}`,
      }).then(() => null);
      } finally {
        clearTimeout(releaseTimer);
        bidInFlightRef.current = false;
      }
    });
  }

  // 🆕 Buy-now snipe: instantly win at the host's snipe price
  async function buyNowSnipe() {
    if (!stream?.snipe_price) return;
    if (!requireBuyerReady("buy")) return;
    if (!cardGate.requireCard()) return;
    if (smartCheckout.blockForConsent()) return;
    if (!user || !profile) return;
    if (isSeller || bidInFlightRef.current) return;
    if (await openStreamFixPaymentIfNeeded()) return;
    if (!auctionLive) return toast.error("No active auction");
    const price = Number(stream.snipe_price);
    bidInFlightRef.current = true;
    try {
      const result = await purchaseLiveAuctionNow((name, args) => (supabase.rpc as any)(name, args), {
        streamId: id,
        buyerId: user.id,
        expectedPrice: price,
      });
      setStream((previous: any) => previous ? {
        ...previous,
        current_bid: price,
        current_bidder_id: user.id,
        winner_id: result.winner_id,
        winning_bid: Number(result.amount),
        ends_at: new Date().toISOString(),
      } : previous);
      safety.touch("buy_now_snipe");
      recordPolicyAcceptance({ data: { context: "instant_win", streamId: id, metadata: { amount: price } } }).catch(() => {});
      endedRef.current = false;
      snapshotRef.current = false;
      await sendMsg(`💥 SNIPE! @${profile.username} hit Buy-Now for $${price} — instant win!`, true);
      toast.success('Instant win confirmed — your order is ready for payment');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Instant-win failed');
    } finally {
      bidInFlightRef.current = false;
    }
  }

  // 🆕 Mod chat action — mute/timeout/ban/unblock
  async function chatAction(
    target: { userId: string; username: string },
    action: LiveAction,
    minutes = 5,
  ) {
    if (!isStaff || !user) return;
    const result = await recordLiveAction(id, user.id, { id: target.userId, username: target.username }, action, action === "timeout" ? minutes * 60 : 0);
    if (!result.ok) return toast.error(result.problem);
    reloadActions.current();
    toast.success(liveActionDone(action, target.username, minutes * 60));
    setChatActionMenu(null);
  }

  // 🆕 Mystery break: numbered slots (1..N). Buyers claim a number, host runs a randomized "spin" reveal at the end.
  async function startBreakMode() {
    if (!isSeller) return;
    const count = Math.max(2, Math.min(50, Number(breakSlotCount) || 0));
    if (count < 2) return toast.error("Pick 2–50 slots");
    const price = Math.max(1, Number(breakPrice) || 0);
    const chars = Array.from(
      { length: count },
      (_, i) =>
        (breakCharacters[i] && breakCharacters[i].trim()) ||
        `${breakPrefix.trim() || "Slot "}${i + 1}`,
    );
    await supabase
      .from("live_streams")
      .update({
        break_mode: "open",
        break_force_visible: false,
        break_slot_count: count,
        break_slot_price: price,
        break_slot_prefix: breakPrefix.trim() || null,
        break_characters: chars,
        break_teams: chars,
      })
      .eq("id", id);
    await sendMsg(
      `🎲 BREAK OPEN — ${count} slots, $${price} each. Tap a slot below to claim!`,
      true,
    );
    toast.success("Break opened");
  }

  function toggleBreakSlotSelection(slotNumber: number) {
    if (breakSlots.some((s) => s.slot_number === slotNumber)) return;
    setSelectedBreakSlots((slots) => {
      const next = slots.includes(slotNumber)
        ? slots.filter((n) => n !== slotNumber)
        : [...slots, slotNumber].sort((a, b) => a - b);
      setSelectionDeadline(next.length > 0 ? Date.now() + 5000 : null);
      return next;
    });
  }

  async function claimSelectedBreakSlots() {
    if (!requireBuyerReady("claim a character")) return;
    if (!user || !profile) return;
    if (isSeller) return toast.error("Host can't claim slots");
    if (await openStreamFixPaymentIfNeeded()) return;
    const slots = selectedBreakSlots.filter((n) => !breakSlots.some((s) => s.slot_number === n));
    if (slots.length === 0) return toast.error("Choose at least one character");
    setClaimingBreakSlots(true);
    const { data, error } = await (supabase.rpc as any)("claim_break_slots", {
      _stream_id: id,
      _slot_numbers: slots,
    });
    setClaimingBreakSlots(false);
    if (error) {
      if ((error as any).code === "23505")
        return toast.error("One of those characters was just claimed");
      return toast.error(error.message);
    }
    const result = Array.isArray(data) ? data[0] : data;
    const count = Number(result?.claimed_count || slots.length);
    const total = Number(
      result?.total_amount || Number((stream as any).break_slot_price || breakPrice) * count,
    );
    await sendMsg(
      `🎟️ @${profile.username} claimed ${count} Mystery Break character${count === 1 ? "" : "s"} ($${total.toFixed(2)})`,
      true,
    );
    await logPaymentEvent({
      streamId: id,
      buyerId: user.id,
      buyerUsername: profile.username,
      orderId: result?.order_id || null,
      eventType: "payment_paid",
      amount: total,
      itemLabel: `Mystery Break · ${count} character${count === 1 ? "" : "s"}`,
    });
    toast.success(`${count} character${count === 1 ? "" : "s"} claimed and paid`);
    setSelectedBreakSlots([]);
    setSelectionDeadline(null);
    setShowViewerBreak(false);
  }

  async function closeBreakClaims() {
    if (!isSeller) return;
    setDrawAnim(true);
    setTimeout(async () => {
      await supabase.from("live_streams").update({ break_mode: "closed" }).eq("id", id);
      setDrawAnim(false);
      await sendMsg(`🔒 Break claims closed — ${breakSlots.length} slots taken.`, true);
      toast.success("Claims closed");
    }, 1500);
  }

  // The protected draw is authoritative; this page never chooses or writes a result.
  async function spinBreakWheel() {
    await breakReveal.start();
  }

  async function setSnipePriceNow() {
    if (!isSeller) return;
    const v = Number(snipePriceInput);
    if (!v || v <= Number(stream.current_bid || 0))
      return toast.error("Snipe price must be above current bid");
    await supabase.from("live_streams").update({ snipe_price: v }).eq("id", id);
    await sendMsg(`💸 Buy-Now SNIPE set at $${v} — first to hit it wins instantly!`, true);
    setSnipePriceInput("");
    toast.success("Snipe price set");
  }

  async function saveCurrencyPref(c: Currency) {
    setViewerCurrency(c);
    if (!user) return;
    await supabase.from("profiles").update({ preferred_currency: c }).eq("id", user.id);
  }

  // ===== Spin Wheel handlers =====
  async function ensureWheel(): Promise<any | null> {
    if (wheel) return wheel;
    if (!isSeller) return null;
    const { data, error } = await supabase
      .from("spin_wheels")
      .insert({
        stream_id: id,
        seller_id: user!.id,
        spin_speed: "10",
      })
      .select()
      .single();
    if (error) {
      toast.error(error.message);
      return null;
    }
    setWheel(data);
    return data;
  }

  async function addWheelSlot() {
    const w = await ensureWheel();
    if (!w) return;
    const label = draftSlotLabel.trim();
    if (!label) return toast.error("Add a label");
    const weight = Math.max(1, Math.min(100, Number(draftSlotWeight) || 1));
    const palette = [
      "#7c3aed",
      "#ec4899",
      "#f59e0b",
      "#10b981",
      "#3b82f6",
      "#ef4444",
      "#06b6d4",
      "#a855f7",
      "#14b8a6",
      "#f97316",
    ];
    const color = palette[wheelSlots.length % palette.length];
    const { error } = await supabase.from("wheel_slots").insert({
      wheel_id: w.id,
      label,
      weight,
      color,
      position: wheelSlots.length,
    });
    if (error) return toast.error(error.message);
    setDraftSlotLabel("");
    setDraftSlotWeight("1");
  }

  async function removeWheelSlot(slotId: string) {
    if (wheel?.is_spinning) return toast.error("Wheel is locked while spinning");
    if (wheel?.is_locked) return toast.error("Wheel is locked — reset it to edit");
    const { error } = await supabase.from("wheel_slots").delete().eq("id", slotId);
    if (error) toast.error(error.message);
  }

  async function updateWheelSpeed(spin_speed: "5" | "10" | "15") {
    if (!wheel || !isSeller) return;
    const { error } = await supabase.from("spin_wheels").update({ spin_speed }).eq("id", wheel.id);
    if (error) toast.error(error.message);
  }
  async function toggleViewerSpin() {
    if (!wheel || !isSeller) return;
    const { error } = await supabase
      .from("spin_wheels")
      .update({ viewer_can_spin: !wheel.viewer_can_spin })
      .eq("id", wheel.id);
    if (error) toast.error(error.message);
  }

  // 🆕 Shuffle slot order on the wheel
  async function shuffleWheelSlots() {
    if (!wheel || !isSeller) return;
    if (wheel.is_spinning) return toast.error("Wheel is locked while spinning");
    if (wheel.pending_decision_slot_id) return toast.error("Decide on the last winner first");
    if (wheel.is_locked) return toast.error("Wheel is locked — reset it to edit");
    const arr = [...wheelSlots];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    // Persist new positions
    const moved = await Promise.all(
      arr.map((s, idx) => supabase.from("wheel_slots").update({ position: idx }).eq("id", s.id)),
    );
    const failed = moved.find((r) => r.error);
    if (failed?.error) return toast.error(failed.error.message);
    toast.success("Slots shuffled");
  }

  // 🆕 Reset the wheel — unlocks editing
  async function resetWheel() {
    if (!wheel || !isSeller) return;
    if (wheel.is_spinning) {
      // A spin whose result was never recorded (the screen was closed) is recorded first, then Reset works.
      const ended = wheel.spin_ends_at ? new Date(wheel.spin_ends_at).getTime() < Date.now() : false;
      if (ended) await settleServerSpin(wheel.id as string, 3);
      return toast.error(ended ? "The last spin was just recorded — choose Keep or Remove, then reset" : "Wheel is still spinning");
    }
    const { error } = await supabase
      .from("spin_wheels")
      .update({
        is_locked: false,
        pending_decision_slot_id: null,
        pending_decision_slot_label: null,
        last_winner_username: null,
        last_winner_slot_label: null,
        last_winner_at: null,
      })
      .eq("id", wheel.id);
    if (error) return toast.error(error.message);
    toast.success("Wheel reset — you can edit slots again");
  }

  // Trigger a spin: host always allowed; viewers only if viewer_can_spin and idle.
  async function triggerSpin() {
    if (!user) return toast.error("Sign in to spin");
    if (!wheel) return toast.error("No wheel yet");
    if (wheel.is_spinning) return;
    if (wheel.pending_decision_slot_id)
      return toast.error("Host must decide on the last winner first");
    const canSpin = isSeller || wheel.viewer_can_spin;
    if (!canSpin) return toast.error("Only the host can spin");
    const active = wheelSlots.filter((s) => s.is_active);
    if (active.length < 2) return toast.error("Add at least 2 slots");

    // The landing slot is chosen by the database (spin_live_wheel); this screen only plays the animation that reveals it.
    type SpinStart = { ok?: boolean; reason?: string; duration_ms?: number };
    const spun = await callDatabaseStep<SpinStart>("spin_live_wheel", { _wheel_id: wheel.id });
    if (!spun.error) {
      const r = spun.data;
      if (r?.ok) {
        setShowWheelOverlay(true);
        wheelLandedRef.current = null;
        const wheelId = wheel.id as string;
        setTimeout(() => void settleServerSpin(wheelId, 0), (r.duration_ms ?? 10000) + 400);
      } else if (r?.reason === "decision_pending") toast.error("Host must decide on the last winner first");
      else if (r?.reason === "not_enough_slots") toast.error("Add at least 2 slots");
      return;
    }
    // The result is never chosen on this screen: if the server step cannot be reached, nothing spins.
    toast.error(isMissingDatabaseStep(spun.error) ? "The wheel is unavailable right now. Please try again shortly." : databaseStepMessage(spun.error, "The wheel could not be spun. Please try again."));
  }

  // Records the result the database already chose. A repeat call records nothing new.
  async function settleServerSpin(wheelId: string, attempt: number) {
    type SpinResult = { ok?: boolean; reason?: string; already_settled?: boolean; slot_label?: string; winner_username?: string };
    const done = await callDatabaseStep<SpinResult>("settle_live_wheel_spin", { _wheel_id: wheelId });
    if (done.error) {
      if (!isMissingDatabaseStep(done.error)) toast.error(databaseStepMessage(done.error, "The wheel result could not be recorded."));
      return;
    }
    const r = done.data;
    if (r?.ok === false && r.reason === "still_spinning" && attempt < 3) {
      setTimeout(() => void settleServerSpin(wheelId, attempt + 1), 1000);
      return;
    }
    if (r?.ok && !r.already_settled && isSeller && r.slot_label) {
      await sendMsg(`🎡 ${r.winner_username || "host"} won "${r.slot_label}" on the wheel!`, true);
    }
  }

  // 🆕 Host's post-spin choice: remove the landed slot or keep it.
  async function decideAfterSpin(action: "remove" | "keep") {
    if (!wheel || !isSeller) return;
    const slotId = wheel.pending_decision_slot_id;
    if (!slotId) return;
    if (action === "remove") {
      const removed = await supabase.from("wheel_slots").delete().eq("id", slotId);
      if (removed.error) return toast.error(removed.error.message);
    }
    const { error } = await supabase
      .from("spin_wheels")
      .update({
        pending_decision_slot_id: null,
        pending_decision_slot_label: null,
      })
      .eq("id", wheel.id);
    if (error) return toast.error(error.message);
    toast.success(action === "remove" ? "Slot removed" : "Slot kept on wheel");
  }

  // Asked of the server before every new round: the video service itself must report the broadcast connected.
  // A round already running is never touched by this; it only decides whether the NEXT one may start.
  async function serverSaysBroadcastReady(): Promise<boolean> {
    let answer: Awaited<ReturnType<typeof checkBroadcastReadyFn>> | null = null;
    try { answer = await checkBroadcastReadyFn({ data: { streamId: id } }); } catch { answer = null; }
    if (answer?.ready === true) return true;
    if (answer?.ready === false) {
      toast.error(answer.reason === "not_connected"
        ? "Your broadcast is not reaching viewers yet. Start the round as soon as the video is connected."
        : "This round cannot start right now.");
      return false;
    }
    // No answer from the video service: fall back to what this page can see of the broadcast itself.
    const seen = usingCompositor ? hostStudio.publishing : usingObs ? playbackState === "live" : true;
    if (!seen) toast.error("Your broadcast has not connected yet. Start the round as soon as the badge shows LIVE.");
    return seen;
  }

  async function startAuction(opts?: { reserved?: boolean }) {
    // Confirmed broadcast interruption (the host's own connection, not one viewer's): no new round starts until
    // the video is back. A round already running keeps its timer and every bid already placed stands.
    // The same holds before the broadcast has connected for the first time: no round starts without a picture.
    if (usingCompositor && !hostStudio.publishing) {
      if (opts?.reserved) releaseAuctionStartLock();
      // The rule is unchanged (no round without a picture reaching buyers); the message names the real reason.
      toast.error(broadcastBlockReason({ cameras: hostStudio.sources.length, camerasWithPicture: hostStudio.sources.filter((s) => hasLiveVideoTrack(s.stream)).length, publishState: hostStudio.publishState, everConnected: hostStudio.everConnected }));
      return;
    }
    if (!canRunAuction(stream, !!isSeller) || !obsEvidenceCleared()) {
      if (opts?.reserved) releaseAuctionStartLock();
      return;
    }
    if (auctionLive || auctionFinalizingRef.current || (!opts?.reserved && auctionStartLockRef.current)) {
      if (opts?.reserved) releaseAuctionStartLock();
      if (!opts?.reserved) toast.error("Finish current round first");
      return;
    }
    if (!(await reserveReadyAuctionStart(reserveAuctionStart, serverSaysBroadcastReady, releaseAuctionStartLock, !!opts?.reserved))) return;
    const sec = Number(editTimerSec) || 60;
    const start = Number(editStartPrice) || 1;
    const nextBidNum = Number((stream as any)?.round_number || 0) + 1;
    const item = quickItem.trim() || unnamedItemTitle(stream?.title, nextBidNum);
    const buyNowRaw = Number(quickBuyNow);
    const buyNow = buyNowRaw > start ? buyNowRaw : null;
    const qty = Math.max(1, Math.min(99, Number(editQuantity) || 1));
    const ends_at = new Date(Date.now() + sec * 1000).toISOString();
    const patch = {
      status: "live" as const,
      listing_type: "auction",
      starting_bid: start,
      default_starting_bid: start,
      default_timer_sec: sec,
      current_bid: start,
      current_bidder_id: null,
      current_item: item,
      item_description: editDesc || null,
      shipping_price: Number(editShipPrice) || 0,
      shipping_method: editShipMethod,
      ends_at,
      winner_id: null,
      winning_bid: null,
      winner_username: null,
      snipe_extends: 0,
      snipe_price: buyNow,
      sudden_death_active: false,
      quick_start_quantity: qty,
      quick_start_remaining: qty - 1,
      voice_trigger_enabled: editVoiceEnabled,
      voice_trigger_phrase: editVoicePhrase.trim().toLowerCase() || "next",
      auction_reveal_mode: editRevealMode,
    } as any;
    // 🆕 Optimistic local update so the host's timer starts ticking instantly,
    // without waiting for the realtime UPDATE round-trip.
    setStream((prev: any) => (prev ? { ...prev, ...patch } : prev));
    endedRef.current = false;
    snapshotRef.current = false;
    const { error } = await supabase.from("live_streams").update(patch).eq("id", id);
    if (error) {
      releaseAuctionStartLock();
      return toast.error(error.message);
    }
    safety.touch("auction_started");
    await sendMsg(
      `▶️ ${item} — ${sec}s, starting $${start}${buyNow ? ` · Buy Now $${buyNow}` : ""}${qty > 1 ? ` · qty ${qty}` : ""}`,
      true,
    );
    setLastQuick({
      item,
      start: String(start),
      timer: String(sec),
      buyNow: buyNow ? String(buyNow) : "",
    });
    setQuickItem("");
    setQuickBuyNow("");
    toast.success(`Auction live — ${sec}s${qty > 1 ? ` · ${qty} rounds queued` : ""}`);
    setShowSettings(false);
  }

  // 🆕 Save voice trigger + quantity without starting an auction
  async function saveAuctionDefaults() {
    if (!isSeller) return;
    const qty = Math.max(1, Math.min(99, Number(editQuantity) || 1));
    await supabase
      .from("live_streams")
      .update({
        default_timer_sec: Number(editTimerSec) || 30,
        default_starting_bid: Number(editStartPrice) || 1,
        shipping_price: Number(editShipPrice) || 0,
        shipping_method: editShipMethod,
        quick_start_quantity: qty,
        voice_trigger_enabled: editVoiceEnabled,
        voice_trigger_phrase: editVoicePhrase.trim().toLowerCase() || "next",
        chat_slow_mode_sec: Math.max(0, Math.min(300, Number(editSlowMode) || 0)),
        auction_reveal_mode: editRevealMode,
      } as any)
      .eq("id", id);
    toast.success("Settings saved");
  }

  // 🆕 One-tap quick auction start — uses inline mini-bar values, no Settings panel
  async function quickStartAuction(opts?: {
    item?: string;
    start?: string;
    timer?: string;
    buyNow?: string;
    reserved?: boolean;
  }): Promise<boolean> {
    if (!isSeller || !stream || !obsEvidenceCleared()) {
      if (opts?.reserved) releaseAuctionStartLock();
      return false;
    }
    if (auctionLive || auctionFinalizingRef.current || (!opts?.reserved && auctionStartLockRef.current)) {
      if (opts?.reserved) releaseAuctionStartLock();
      if (!opts?.reserved) toast.error("Finish current round first");
      return false;
    }
    if (!(await reserveReadyAuctionStart(reserveAuctionStart, serverSaysBroadcastReady, releaseAuctionStartLock, !!opts?.reserved))) return false;
    const sec = Math.max(5, Math.min(600, Number(opts?.timer ?? editTimerSec) || 30));
    const start = Math.max(1, Number(opts?.start ?? editStartPrice) || 1);
    const nextBidNum = Number((stream as any)?.round_number || 0) + 1;
    const item = (opts?.item ?? quickItem).trim() || unnamedItemTitle(stream?.title, nextBidNum);
    const buyNowRaw = Number(opts?.buyNow ?? quickBuyNow);
    const buyNow = buyNowRaw > start ? buyNowRaw : null;
    const ends_at = new Date(Date.now() + sec * 1000).toISOString();
    const patch: any = {
      status: "live",
      listing_type: "auction",
      starting_bid: start,
      default_starting_bid: start,
      default_timer_sec: sec,
      current_bid: start,
      current_bidder_id: null,
      current_item: item,
      ends_at,
      winner_id: null,
      winning_bid: null,
      winner_username: null,
      snipe_extends: 0,
      snipe_price: buyNow,
      sudden_death_active: false,
      // 🆕 Carry the host's latest shipping selection so viewers see the right price
      shipping_price: Number(editShipPrice) || 0,
      shipping_method: editShipMethod,
      voice_trigger_enabled: editVoiceEnabled,
      voice_trigger_phrase: editVoicePhrase.trim().toLowerCase() || "next",
    };
    setStream((prev: any) => (prev ? { ...prev, ...patch } : prev));
    endedRef.current = false;
    snapshotRef.current = false;
    const { error } = await supabase.from("live_streams").update(patch).eq("id", id);
    if (error) {
      releaseAuctionStartLock();
      toast.error(error.message);
      return false;
    }
    safety.touch("auction_started");
    await sendMsg(
      `▶️ ${item} — ${sec}s · start $${start}${buyNow ? ` · Buy Now $${buyNow}` : ""}`,
      true,
    );
    setLastQuick({
      item,
      start: String(start),
      timer: String(sec),
      buyNow: buyNow ? String(buyNow) : "",
    });
    setQuickItem("");
    setQuickBuyNow("");
    toast.success("Round started");
    return true;
  }

  async function repeatLastQuick() {
    if (!lastQuick) return;
    await quickStartAuction(lastQuick);
  }

  // 🆕 Persist edited break character labels (allowed any time)
  async function saveBreakCharacters(next: string[]) {
    if (!isSeller || !stream) return;
    await supabase.from("live_streams").update({ break_characters: next }).eq("id", id);
  }

  // Auction ends only by timer (no manual end button for host)

  async function shareLiveTo(recipientId: string, recipientUsername: string) {
    if (!user || !profile) return toast.error("Sign in to share");
    const link = `/live/${id}`;
    const content = `📺 Check out this live: "${stream.title}" ${window.location.origin}${link}`;
    await supabase.from("direct_messages").insert({
      sender_id: user.id,
      sender_username: profile.username,
      recipient_id: recipientId,
      content,
    });
    void notifyActivity({ data: { event: "share_live", streamId: id, recipientId } }).catch(() => {});
    toast.success(`Shared with @${recipientUsername}`);
    setShareOpen(false);
    setShareQuery("");
  }

  async function searchUsers(q: string, setter: (rows: any[]) => void) {
    if (!q.trim()) return setter([]);
    const { data } = await (supabase.rpc as any)("search_public_profiles", {
      _query: q,
      _limit: 8,
    });
    setter(data || []);
  }

  // Compute how much current viewer already spent on shout-outs in this stream
  useEffect(() => {
    if (!user) {
      setMySpent(0);
      return;
    }
    const total = shoutouts
      .filter((s) => s.buyer_id === user.id)
      .reduce((a, b) => a + Number(b.amount || 0), 0);
    setMySpent(total);
  }, [shoutouts, user]);

  async function sendShoutout() {
    if (!user || !profile) return toast.error("Sign in to send a shout-out");
    if (isSeller) return toast.error("Sellers can't shout out themselves");
    const msg = shoutoutMsg.trim();
    if (!msg) return toast.error("Tell the seller what to shout!");
    if (msg.length > 140) return toast.error("Keep it under 140 chars");
    const amt = Math.max(5, Math.min(50, Number(shoutoutAmt) || 5));
    const remaining = 50 - mySpent;
    if (amt > remaining)
      return toast.error(`You have $${remaining} shout-out budget left for this stream`);
    const { data: shout, error } = await supabase.from("stream_shoutouts").insert({
      stream_id: id,
      seller_id: stream.seller_id,
      buyer_id: user.id,
      buyer_username: profile.username,
      message: msg,
      amount: amt,
    }).select("id").single();
    if (error) return toast.error(error.message);
    await sendMsg(`📣 @${profile.username} sent a $${amt} shout-out: "${msg}"`, true);
    if (shout?.id) void notifyActivity({ data: { event: "shoutout", shoutoutId: shout.id } }).catch(() => {});
    toast.success("Shout-out sent! (safe mode — no real charge)");
    setShoutoutOpen(false);
    setShoutoutMsg("");
    setShoutoutAmt(5);
  }

  async function finalizeAuctionRound() {
    if (!stream) return;
    if (auctionFinalizingRef.current) return;
    auctionFinalizingRef.current = true;
    setAuctionFinalizing(true);
    releaseAuctionStartLock();
    safety.touch("auction_finalized");
    const winnerId = stream.current_bidder_id;
    const winningBid = Number(stream.current_bid || 0);

    // 🔒 Server-authoritative finalize: locks winner, creates order, receipt,
    // notifications, audit log, listing/vault sync — all atomically.
    const { data: finRes, error: finErr } = await (supabase.rpc as any)("finalize_auction_round", {
      _stream_id: id,
    });
    if (finErr) {
      console.error("[live] finalize_auction_round failed", finErr);
      // Soft-fail: clear the timer locally so the UI recovers
      if (isSeller) await supabase.from("live_streams").update({ ends_at: null }).eq("id", id);
      releaseAuctionFinalizing();
      return;
    }
    // Attach this round's photo(s) and clip to exactly this order; never blocks the sale.
    if (isSeller && finRes?.order_id && !finRes.no_winner) void evidence.attachToOrder(String(finRes.order_id));
    if (isSeller && finRes?.no_winner) evidence.clearRound();

    if (winnerId && finRes && !finRes.no_winner) {
      const winnerUsername = finRes.winner_username || "buyer";
      const nextRound = Number(finRes.round_number || stream.round_number || 1);
      const itemName = stream.current_item || stream.title;
      // 🆕 Animated SOLD overlay + sound (host-side trigger; viewers see chat msg)
      setSoldBanner({ key: Date.now(), item: itemName, user: winnerUsername, amount: winningBid });
      playSfx("sold");
      // Chat announcement (best-effort, non-authoritative) — viewers also see this
      await sendMsg(
        `🏆 Bid #${nextRound} — "${itemName}" sold to @${winnerUsername} for $${winningBid}`,
        true,
      );
      // Pre-selected reveal (UX only)
      const revealMode = (stream as any).auction_reveal_mode as string | undefined;
      if (isSeller && revealMode === "wheel") triggerSpin().catch(() => {});
      else if (isSeller && revealMode === "break") spinBreakWheel().catch(() => {});

      // ⛔ Do NOT auto-rearm/start the next round. The host explicitly wants
      // only one active auction at a time — they trigger the next round
      // themselves via voice phrase ("next" / per-card trigger) or by
      // clicking Start. Just clear timer state so voice re-activates.
      setTimeout(async () => {
        try {
          if (isSeller) {
            await supabase
              .from("live_streams")
              .update({ ends_at: null, current_bidder_id: null, current_bid: 0 })
              .eq("id", id);
          }
        } catch (e) {
          console.warn("[live] clear round state failed", e);
        }
        endedRef.current = false;
        snapshotRef.current = false;
        releaseAuctionFinalizing();
      }, 2500);
    } else {
      // No winner: clear timer locally so host can trigger the next round.
      setTimeout(async () => {
        try {
          if (isSeller) {
            await supabase
              .from("live_streams")
              .update({ ends_at: null, current_bidder_id: null, current_bid: 0 })
              .eq("id", id);
          }
        } catch {}
        endedRef.current = false;
        snapshotRef.current = false;
        releaseAuctionFinalizing();
      }, 2500);
    }

  }

  const [endLiveOpen, setEndLiveOpen] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const endingSessionRef = useRef(false);
  const [pauseMessageDraft, setPauseMessageDraft] = useState("");
  async function endLive() {
    if (!isSeller) return;
    setPauseMessageDraft("");
    setEndLiveOpen(true);
  }
  // Track minutes streamed; called from pause / end paths.
  async function recordStreamMinutes() {
    try {
      if (!stream?.started_at || !user) return;
      await (supabase.rpc as any)("record_stream_minutes", { _stream_id: id });
    } catch {}
  }
  async function pauseLiveFor3h() {
    if (!isSeller) return;
    if (auctionLive) await finalizeAuctionRound();
    const until = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const msg = pauseMessageDraft.trim().slice(0, 140) || null;
    const { error: pauseError } = await supabase
      .from("live_streams")
      .update({
        status: "paused",
        is_active: false,
        pause_until: until,
        pause_message: msg,
        pause_started_at: new Date().toISOString(),
      } as any)
      .eq("id", id);
    if (pauseError) return toast.error(`Could not pause the stream: ${pauseError.message}`);
    await recordStreamMinutes();
    await sendMsg(msg ? `⏸️ Host paused: ${msg}` : `⏸️ Host paused — back within 3 hours`, true);
    toast.success("Live paused — resume within 3 hours");
    stopLegacyCameraPreview();
    setEndLiveOpen(false);
  }
  async function resumeLive() {
    if (!user || !isSeller || !stream || stream.status !== 'paused') return;
    if (stream.cf_playback_hls && !usingCompositor) {
      await confirmObsActivation();
      return;
    }
    const reconnecting = usingCompositor;
    const { error: resumeError } = await supabase
      .from("live_streams")
      .update({
        status: reconnecting ? 'scheduled' : "live",
        is_active: !reconnecting,
        pause_until: null,
        ended_at: null,
        pause_message: null,
        pause_started_at: null,
      } as any)
      .eq("id", id).eq('seller_id', user.id).eq('status', 'paused');
    if (resumeError) return toast.error(`Could not resume: ${resumeError.message}`);
    if (!reconnecting) await sendMsg(`▶️ Host is back — live resumed`, true);
    toast.success(reconnecting ? 'Reconnect your cameras — the room returns to LIVE after ingest connects.' : 'Live resumed');
  }

  async function switchToBrowserInput(flex: boolean) {
    if (!user || !isSeller || !stream || stream.status === 'ended') return;
    if (stream.cf_playback_hls && !stream.cf_whip_url) return toast.error(OBS_SWITCH_BLOCKER);
    setSwitchingToBrowserCam(true);
    const previous = {
      cf_live_input_id: stream.cf_live_input_id ?? null,
      cf_rtmps_url: stream.cf_rtmps_url ?? null,
      cf_stream_key: stream.cf_stream_key ?? null,
      cf_whip_url: stream.cf_whip_url ?? null,
    };
    let input: Awaited<ReturnType<typeof invokeProvisionedInput>> | null = null;
    try {
      input = await invokeProvisionedInput(backendInvoke, `${flex ? 'Flex cameras' : 'Browser camera'} — ${stream.title || id}`, stream.is_private === true);
      const { error: credentialError } = await supabase.from('live_stream_credentials' as any)
        .upsert(privateCredentialRow(id, input), { onConflict: 'stream_id' }).select('stream_id').single();
      if (credentialError) {
        await disableProvisionedInput(input.live_input_id, backendInvoke).catch(() => {});
        throw new Error('New camera credentials could not be saved. The previous connection was kept.');
      }
      const patch = { ...publicPlaybackFields(input), status: 'scheduled', is_active: false };
      const { error: playbackError } = await supabase.from('live_streams').update(patch).eq('id', id).eq('seller_id', user.id);
      if (playbackError) {
        const { error: restoreError } = await supabase.from('live_stream_credentials' as any).upsert({ stream_id: id, ...previous }, { onConflict: 'stream_id' });
        await disableProvisionedInput(input.live_input_id, backendInvoke).catch(() => {});
        throw new Error(restoreError ? 'Camera switch failed and credential restoration needs review.' : 'Playback could not be updated. The previous connection was restored.');
      }
      if (previous.cf_live_input_id && previous.cf_live_input_id !== input.live_input_id) {
        try { await disableProvisionedInput(previous.cf_live_input_id, backendInvoke); }
        catch { toast.warning('New camera saved, but the previous input could not be disabled. Cleanup is required.'); }
      }
      const savedCredentials = privateCredentialRow(id, input);
      if (activeViewer.current !== user.id) return;
      setStream((prev: any) => (prev?.id === id ? { ...prev, ...patch, ...savedCredentials } : prev));
      setShowHostCameraEditor(true);
      setHostCameraPanelCollapsed(false);
      toast.success('Camera credentials saved. The room goes LIVE after browser ingest connects.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not switch to browser camera');
    } finally {
      setSwitchingToBrowserCam(false);
    }
  }

  async function switchObsToBrowserCamera() { await switchToBrowserInput(false); }
  async function enableFlexCameraStudio() { await switchToBrowserInput(true); }

  async function confirmObsActivation() {
    if (!user || !isSeller || !stream?.cf_live_input_id || activatingObs || !['scheduled', 'paused'].includes(stream.status)) return;
    if (!obsEvidenceCleared()) return;
    const ownerId = user.id;
    setActivatingObs(true);
    try {
      const result = await activateObs({ data: { streamId: id, inputId: stream.cf_live_input_id } });
      if (activeViewer.current !== ownerId || !result.activated) return;
      // Readback/realtime owns the room state; never stamp LIVE from a URL flag or a poll hint.
      toast.success('OBS activation was verified.');
      notifyGoingLive({ data: { streamId: id } }).catch(() => {});
    } catch { if (activeViewer.current === ownerId) toast.error('OBS activation could not be confirmed. Refresh the room and retry.'); }
    finally { if (activeViewer.current === ownerId) setActivatingObs(false); }
  }

  // End Live: the server decides. A round a bidder still holds finishes on its own timer first (the video stays
  // on until then); a repeat tap or a retry never creates a second order or charge because every step is idempotent.
  const [endWait, setEndWait] = useState<number | null>(null);
  const [endedSummary, setEndedSummary] = useState(false);
  const endRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadShowSummary = useServerFn(getShowSummary);
  useEffect(() => () => { if (endRetryTimer.current) clearTimeout(endRetryTimer.current); }, []);
  function cancelPendingEnd() {
    if (endRetryTimer.current) clearTimeout(endRetryTimer.current);
    endRetryTimer.current = null; setEndWait(null);
  }
  async function confirmEndLive() {
    if (!isSeller || endingSessionRef.current) return;
    endingSessionRef.current = true;
    setEndingSession(true);
    if (endRetryTimer.current) clearTimeout(endRetryTimer.current);
    endRetryTimer.current = null;
    try {
      const result = await terminateSession({ data: { streamId: id } });
      if (!result.ended) {
        // A bidder holds the round: keep broadcasting and finish by ourselves when the timer is up.
        setEndWait(result.waitSeconds);
        endRetryTimer.current = setTimeout(() => { void confirmEndLive(); }, (result.waitSeconds + 1) * 1000);
        return;
      }
      setEndWait(null);
      hostStudio.stopPublish();
      for (const source of hostStudio.sources) hostStudio.removeSource(source.id); // releases cameras and microphones
      stopLegacyCameraPreview();
      setCallJoined(false);
      setStream((previous: any) => previous ? { ...previous, status: 'ended', is_active: false } : previous);
      await recordStreamMinutes();
      if (!result.alreadyEnded) await sendMsg(`🛑 Live ended`, true);
      toast.success('Live ended');
      setEndLiveOpen(false);
      const summary = await loadShowSummary({ data: { streamId: id } }).catch(() => null);
      if (summary && summary.orders > 0) nav({ to: '/store', search: { section: 'orders', show: id } });
      else setEndedSummary(true);
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'The show could not be closed just now. Nothing was charged twice; please try End Live again.');
    } finally {
      endingSessionRef.current = false;
      setEndingSession(false);
    }
  }

  // ===== K.O. (KickOut) =====
  async function confirmKO(dests: KODestination[], message: string) {
    if (!isSeller || !stream) return;
    let validDests: KODestination[];
    if (needsCreatorHandoff(dests)) {
      if (auctionLive) { toast.error("Finish the auction round before an offline KickOut handoff."); return; }
      const { data, error } = await (supabase.rpc as any)("start_profile_ko", {
        _stream: id, _members: dests.map((d) => d.seller_id), _message: message,
      });
      if (error) {
        toast.error(error.code === "PGRST202" ? "Offline KickOut handoffs await the approved database update. Your show has not ended." : error.message);
        return;
      }
      validDests = data as KODestination[];
    } else {
      const ids = dests.map((d) => d.stream_id).filter((id): id is string => !!id);
      const { data: liveCheck, error: readError } = await supabase.from("live_streams").select("id, status").in("id", ids);
      if (readError) { toast.error("Destinations could not be rechecked. Your show has not ended."); return; }
      const liveSet = new Set((liveCheck ?? []).filter((s) => s.status === "live").map((s) => s.id));
      validDests = dests.filter((d) => d.stream_id && liveSet.has(d.stream_id));
      if (!validDests.length) { toast.error("No live destinations available. Pick the creator again for a profile handoff."); return; }
      if (auctionLive) await finalizeAuctionRound();
      const { error } = await supabase.from("live_streams").update({ ko_active: true, ko_message: message || null,
        ko_destinations: validDests as any, ko_started_at: new Date().toISOString() }).eq("id", id);
      if (error) { toast.error("KickOut could not start. Your show has not ended."); return; }
    }
    await sendMsg(
      `⚡ K.O.! Sending viewers to ${validDests.map((d) => "@" + d.username).join(", ")}`,
      true,
    );
    setKoOpen(false);
    toast.success("Kicking viewers out…");

    // Wait for viewer transition (3s alert + up to 5s pick) then end stream
    setTimeout(async () => {
      await supabase
        .from("live_streams")
        .update({
          status: "ended",
          is_active: false,
          ended_at: new Date().toISOString(),
          pause_until: null,
          ko_active: false,
        })
        .eq("id", id);
      stopLegacyCameraPreview();
      nav({ to: "/store" });
    }, 9000);
  }

  // Enrich KO destinations with title + viewer counts when overlay active
  useEffect(() => {
    if (
      !stream?.ko_active ||
      !Array.isArray(stream?.ko_destinations) ||
      stream.ko_destinations.length === 0
    ) {
      setKoEnrichedDests([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const dests = stream.ko_destinations as KODestination[];
      const ids = dests.map((d) => d.stream_id).filter((id): id is string => !!id);
      const [{ data: streams }, { data: pres }] = await Promise.all([
        supabase.from("live_streams").select("id, title, category, status").in("id", ids),
        (supabase.rpc as any)("live_stream_viewer_counts", { _stream_ids: ids }),
      ]);
      if (cancelled) return;
      const byId = new Map((streams || []).map((s: any) => [s.id, s]));
      const counts: Record<string, number> = {};
      (pres || []).forEach((r: any) => {
        counts[r.stream_id] = r.viewers;
      });
      const enriched = dests
        .map((d) => {
          if (!d.stream_id) return d;
          const meta: any = byId.get(d.stream_id);
          if (!meta || meta.status !== "live") return null;
          return {
            ...d,
            title: meta.title,
            category: meta.category,
            viewers: counts[d.stream_id] || 0,
          };
        })
        .filter(Boolean);
      setKoEnrichedDests(enriched as any[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [stream?.ko_active, JSON.stringify(stream?.ko_destinations || [])]);

  // Instant scan from the host's live preview frame — no full-screen takeover.
  // Captures current frame, sends to AI, auto-crops to the card's bounding box,
  // then pushes the result straight into the AI Spotlight + auction flow.
  async function quickLiveScan() {
    if (!isSeller) return;
    if (liveScanBusy) return;
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) {
      // No live preview available — fall back to the full scanner UI.
      setScanning(true);
      return;
    }
    setLiveScanBusy(true);
    try {
      const srcW = v.videoWidth;
      const srcH = v.videoHeight;
      const MAX = 1280;
      const scale = Math.min(1, MAX / Math.max(srcW, srcH));
      const fw = Math.round(srcW * scale);
      const fh = Math.round(srcH * scale);
      const full = document.createElement("canvas");
      full.width = fw;
      full.height = fh;
      const fctx = full.getContext("2d");
      if (!fctx) throw new Error("Canvas error");
      fctx.drawImage(v, 0, 0, fw, fh);
      const fullUrl = full.toDataURL("image/jpeg", 0.85);

      toast.message("AI scanning card…");
      const { data, error } = await supabase.functions.invoke("scan-card", {
        body: { image: fullUrl, source: "live-quick" },
      });
      if (error || (data as any)?.error) {
        const msg = (data as any)?.error || error?.message || "Scan failed";
        toast.error(msg);
        return;
      }
      const r: any = data;

      // Auto-crop to the 4 corners of the card. Prefer the AI-returned bbox;
      // fall back to a sensible center crop (cards are usually held in the middle of frame).
      let croppedUrl = fullUrl;
      const bbox = r?.bbox;
      const pad = 0.04;
      const doCrop = (nx: number, ny: number, nw: number, nh: number) => {
        const cx = Math.max(0, Math.min(1, nx - pad));
        const cy = Math.max(0, Math.min(1, ny - pad));
        const cw = Math.max(0.05, Math.min(1 - cx, nw + pad * 2));
        const ch = Math.max(0.05, Math.min(1 - cy, nh + pad * 2));
        const x = cx * fw,
          y = cy * fh,
          w = cw * fw,
          h = ch * fh;
        const c = document.createElement("canvas");
        c.width = Math.max(64, Math.round(w));
        c.height = Math.max(64, Math.round(h));
        const cctx = c.getContext("2d");
        if (cctx) {
          cctx.drawImage(full, x, y, w, h, 0, 0, c.width, c.height);
          croppedUrl = c.toDataURL("image/jpeg", 0.9);
        }
      };
      if (bbox && Number(bbox.w) > 0.05 && Number(bbox.h) > 0.05) {
        doCrop(Number(bbox.x), Number(bbox.y), Number(bbox.w), Number(bbox.h));
      } else {
        // Fallback: center crop ~ trading-card aspect (2.5:3.5)
        doCrop(0.22, 0.12, 0.56, 0.76);
      }

      // Use the same "identify-card" lookup the vault uses so the spotlight
      // labels the correct set / year / number from the TCG database instead
      // of the scanner's free-text guess.
      let authoritative: any = null;
      try {
        const q = [
          r?.name,
          r?.tcg_number ? `#${r.tcg_number}` : "",
          r?.set ? `set: ${r.set}` : "",
          r?.year ? `year: ${r.year}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        if (q.trim()) {
          const { data: idData } = await supabase.functions.invoke("identify-card", {
            body: { query: q, language: (r as any)?.language },
          });
          if (idData && (idData as any).name) authoritative = idData;
        }
      } catch {
        /* non-fatal */
      }

      // Hand off to the existing spotlight + auction pipeline.
      await onScanResult({
        ...r,
        ...(authoritative
          ? {
              name: authoritative.name || r.name,
              category: authoritative.category || r.category,
              set: authoritative.set || (r as any).set,
              year: authoritative.year || (r as any).year,
              tcg_number: authoritative.tcg_number || (r as any).tcg_number,
              estimated_value: authoritative.estimated_value || (r as any).estimated_value,
            }
          : {}),
        image: croppedUrl,
      });
    } catch (e: any) {
      toast.error(e?.message || "Live scan failed");
    } finally {
      setLiveScanBusy(false);
    }
  }

  async function onScanResult(r: {
    name: string;
    category: string;
    trend: string;
    image: string;
    language?: string;
  }) {
    setScanning(false);
    if (!isSeller) return;
    let useQuick = !!stream.quick_start_enabled && !auctionLive;
    const start = Number(stream.default_starting_bid || editStartPrice || 1);
    const sec = Number(stream.default_timer_sec || editTimerSec || 30);
    const cond = stream.default_condition || null;

    // Get HYPE-only AI blurb (NEVER prices) for live streams
    let hypeName = r.name;
    let hypeCategory = r.category;
    // Prefer the authoritative set passed in from identify-card (vault scanner)
    let hypeSet = (r as any).set || "";
    let hypeVibe = r.trend || "Solid Pickup 💪";
    let hypeLines: string[] = [];
    try {
      const { data: hype, error: hypeErr } = await supabase.functions.invoke("live-card-hype", {
        body: { image: r.image, language: r.language },
      });
      if (!hypeErr && hype) {
        hypeName = hype.name || hypeName;
        hypeCategory = hype.category || hypeCategory;
        // Only use AI guess for set if we don't already have an authoritative one
        if (!hypeSet) hypeSet = hype.set_guess || "";
        hypeVibe = hype.rarity_vibe || hypeVibe;
        hypeLines = Array.isArray(hype.hype_lines) ? hype.hype_lines : [];
      }
    } catch {
      /* fall back to scan */
    }

    // Show movable card spotlight (price-free) — broadcast to viewers
    const spotlight = {
      id: `sp-${Date.now()}`,
      name: hypeName,
      category: hypeCategory,
      set_guess: hypeSet,
      rarity_vibe: hypeVibe,
      image: r.image,
      hype_lines: hypeLines,
    };
    setHypeCard(spotlight);
    spotlightChanRef.current?.send({ type: "broadcast", event: "show", payload: spotlight });

    // Persist the scanned card to the seller's vault as 'available' so that
    // finalize_auction_round() can flip it to 'sold' + sync any matching
    // market listing once the auction ends.
    try {
      // A camera frame is stored as a picture file first; the Vault item keeps only its link.
      const scanPhoto = (await linkPhotos({ image: r.image || null }, vaultPhotoUploader(user!.id)).catch(() => ({ image: null }))).image;
      await supabase.from("vault_cards").insert({
        user_id: user!.id,
        name: hypeName,
        category: hypeCategory || "Trading Card",
        image_url: scanPhoto,
        estimated_value: Number((r as any).estimated_value) || 0,
        tcg_number: (r as any).tcg_number || null,
        tcg_set: (r as any).set || hypeSet || null,
        tcg_year: (r as any).year ? String((r as any).year) : null,
        condition: "NM",
        status: "available",
      });
    } catch {
      /* non-fatal */
    }

    // Pin the card to the stream so the finalize RPC can match it to vault/market.
    try {
      await supabase
        .from("live_streams")
        .update({
          pinned_card: {
            name: hypeName,
            set: (r as any).set || hypeSet || null,
            year: (r as any).year || null,
            number: (r as any).tcg_number || null,
            rarity: (r as any).rarity || null,
            variant: (r as any).variant || null,
            image: r.image || null,
            market_value: (r as any).estimated_value || null,
            pinned_at: new Date().toISOString(),
          },
        } as any)
        .eq("id", stream.id);
    } catch {
      /* non-fatal */
    }

    // A scan may still spotlight and hype a card when starting is refused.
    // Acquire the lock after the asynchronous scan work, so concurrent starts cannot race it.
    if (useQuick) {
      useQuick = canRunAuction(stream, !!isSeller) && obsEvidenceCleared()
        && await reserveReadyAuctionStart(reserveAuctionStart, serverSaysBroadcastReady, releaseAuctionStartLock);
    }
    const update: any = {
      current_item: hypeName,
      item_image_url: r.image,
      current_condition: cond,
    };
    if (useQuick) {
      update.current_bid = start;
      update.current_bidder_id = null;
      const qty = Math.max(
        1,
        Math.min(99, Number(stream.quick_start_quantity || editQuantity || 1)),
      );
      update.status = "live";
      update.listing_type = "auction";
      update.starting_bid = start;
      update.ends_at = new Date(Date.now() + sec * 1000).toISOString();
      update.winner_id = null;
      update.winning_bid = null;
      update.winner_username = null;
      update.snipe_extends = 0;
      update.snipe_price = null;
      update.sudden_death_active = false;
      update.quick_start_quantity = qty;
      update.quick_start_remaining = qty - 1;
      endedRef.current = false;
      snapshotRef.current = false;
    }
    // Confirm the write before showing a started round; scans during a round only pin and hype.
    if (useQuick || (!auctionLive && !auctionStartLockRef.current && !auctionFinalizingRef.current)) {
      const { error } = await supabase.from("live_streams").update(update).eq("id", id);
      if (error) {
        if (useQuick) releaseAuctionStartLock();
        toast.error(error.message);
        return;
      }
      setStream((prev: any) => (prev ? { ...prev, ...update } : prev));
    }

    // Post hype to chat as AI hype messages (no price)
    if (useQuick) {
      sendMsg(`▶️ ${hypeName}${cond ? ` [${cond}]` : ""} — ${sec}s round`, true);
    }
    sendMsg(`${hypeName} — ${hypeVibe}`, true, { isHype: true });
    for (const line of hypeLines.slice(0, 2)) {
      sendMsg(line, true, { isHype: true });
    }
    toast.success(useQuick ? "Auction auto-started" : "Card scanned");
  }

  function swipeStream(dir: 1 | -1) {
    if (!allStreams.length || !stream) return;
    const idx = allStreams.findIndex((s) => s.id === stream.id);
    if (idx < 0) return;
    const next = allStreams[(idx + dir + allStreams.length) % allStreams.length];
    if (next && next.id !== stream.id) nav({ to: "/live/$id", params: { id: next.id } });
  }

  function onTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  }
  function onTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current == null || touchStartY.current == null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (!isSeller && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) swipeStream(dx < 0 ? 1 : -1);
  }

  function startHold(e: React.PointerEvent) {
    e.preventDefault();
    if (isSeller || !stream) return;
    setHoldAdd(0);
    const startY = e.clientY;
    let lastStep = 0;
    const move = (ev: PointerEvent) => {
      const dy = startY - ev.clientY;
      const steps = Math.max(0, Math.floor(dy / 40));
      if (steps !== lastStep) {
        lastStep = steps;
        setHoldAdd(steps * 3);
      }
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const inc = Number(stream.min_bid_increment || 1);
      const add = lastStep > 0 ? lastStep * 3 : inc;
      const next = Number(stream.current_bid || 0) + add;
      setHoldAdd(0);
      await placeBidAmount(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  if (!stream)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading...
      </div>
    );

  const ended = stream.status === "ended";
  const paused = stream.status === "paused";
  const pauseExpiresAt = paused && stream.pause_until ? new Date(stream.pause_until).getTime() : 0;
  const pauseExpired = paused && pauseExpiresAt > 0 && pauseExpiresAt < now;
  const pauseMsLeft = Math.max(0, pauseExpiresAt - now);
  const bidDisabled = isSeller || ended || paused || !auctionLive;
  const hostStudioCameras = hostStudio.sources.filter((s) => s.kind === "camera");
  const hostCameraRows = cameraRows({ sources: hostStudio.sources.map((s) => ({ id: s.id, kind: s.kind, label: s.label, deviceId: s.deviceId, visible: s.visible, ownsStream: s.ownsStream, hasVideo: hasLiveVideoTrack(s.stream), noPicture: s.stream.getVideoTracks().some((t) => t.readyState === "live" && t.muted) })), devices: hostStudio.cameraDevices, lostIds: hostStudio.lostSourceIds, recoveringIds: hostStudio.recoveringIds, paused: hostStudio.cameraPaused });
  const hostSpareCameras = hostStudio.cameraDevices.filter((d) => d.deviceId && !hostStudio.sources.some((s) => s.kind === "camera" && s.deviceId === d.deviceId)).map((d) => ({ deviceId: d.deviceId, label: d.label }));
  const hostFeedsDown = allFeedsDown(hostCameraRows);
  hostFeedsDownRef.current = hostFeedsDown;
  const hostStudioCameraAccessNeeded =
    hostStudio.cameraDevices.length === 0 || hostStudio.cameraDevices.some((d) => !d.label);
  // Host mic = all camera-source audio tracks combined. "Muted" when every
  // camera source is muted (or there are none with audio).
  const hostMicMuted =
    hostStudioCameras.length === 0 ? false : hostStudioCameras.every((s) => s.muted);
  function toggleHostMic() {
    const nextMuted = !hostMicMuted;
    for (const s of hostStudioCameras) {
      if (!!s.muted !== nextMuted) hostStudio.toggleMute(s.id);
    }
    toast.message(nextMuted ? "Host mic muted" : "Host mic on");
  }
  // Companion Mode camera control. The broadcasting device publishes its cameras to the host's other device and
  // applies its layout, main-camera and microphone requests; nothing here starts, stops or moves a broadcast.
  const remoteRole = !isSeller || ended ? "off" : usingCompositor ? "broadcaster" : companionMode ? "companion" : "off";
  const remoteState: RemoteState | null = remoteRole === "broadcaster" ? {
    scene: hostStudio.scene === "solo" || hostStudio.scene === "split" || hostStudio.scene === "grid" ? hostStudio.scene : "freeform",
    micMuted: hostMicMuted, micAvailable: hostStudioCameras.length > 0,
    cameras: hostCameraRows.map((row, i) => ({ key: row.id, name: sellerCameraName(row.name, i + 1), state: row.state, stateLabel: row.stateLabel, main: hostStudio.activeId === row.id })),
  } : null;
  const applyRemoteCommand = (command: RemoteCommand) => {
    if (command.kind === "scene") hostStudio.setScene(command.scene);
    else if (command.kind === "main") hostStudio.setActiveId(command.key);
    else if (command.kind === "mic" && command.muted !== hostMicMuted) toggleHostMic();
  };
  const hostStudioScenes: { id: StudioScene; label: string; Icon: typeof Square }[] = [
    { id: "solo", label: "Solo", Icon: Square },
    { id: "split", label: "Split", Icon: SplitSquareHorizontal },
    { id: "grid", label: "Grid", Icon: Grid2X2 },
    { id: "freeform", label: "Move", Icon: Move },
  ];

  async function scanHostStudioCameras() {
    const devices = hostStudioCameraAccessNeeded
      ? await hostStudio.requestCameraPermission()
      : await hostStudio.refreshDevices();
    if (devices.length > 0)
      toast.success(`${devices.length} camera${devices.length === 1 ? "" : "s"} found`);
  }

  // One chat line, shared by the Public and Team lists on every screen size.
  const chatTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); };
  const renderChatRow = (m: any) => {
                if (m.legacyMod) return <div key={m.id} className="max-w-full rounded-lg bg-white/10 px-2 py-1 text-xs text-white"><span className="font-bold">@{m.username}</span><time className="ml-2 text-[10px] text-white/50" dateTime={m.created_at}>{chatTime(m.created_at)}</time><p className="whitespace-pre-wrap break-words">{m.content}</p></div>;
                if (m.is_activity) {
                  const line = activityLine(m.kind, (m.members as { name: string }[]).map((x) => x.name));
                  const shown = (m.members as { key: string; name: string }[]).filter((x) => line.shown.includes(x.name));
                  return <p key={m.id} data-testid="activity-notice" className="w-full px-1 text-center text-[11px] leading-tight text-white/55">
                    {shown.map((member, i) => <span key={member.name}>{i > 0 && (line.rest === 0 ? " and " : ", ")}<button type="button" onClick={() => setChatActionMenu({ userId: member.key || null, username: member.name })} className="min-h-6 font-semibold text-white/85 underline-offset-2 hover:underline">{member.name}</button></span>)}
                    {line.rest > 0 && ` and ${line.rest} ${line.rest === 1 ? "other" : "others"}`} {line.verb}
                  </p>;
                }
                const parts = String(m.content).split(/(@[A-Za-z0-9_]+)/g);
                const isBlocked = m.user_id && chatBlockSet.has(m.user_id);
                const aud = (m as any).audience || "public";
                const isModOnly = aud === "mods_only";
                const isHostMods = aud === "host_mods";
                const role = liveChatRole(m.user_id, stream?.seller_id, modUserIdSet);
                return (

                  <div
                    key={m.id}
                    data-chat-row
                    className={`w-fit max-w-full rounded-lg border-l-2 px-2 py-1 text-[14px] leading-snug text-white break-words [overflow-wrap:anywhere] md:text-[13px] ${
                      isBlocked
                        ? "border-red-300/60 bg-red-500/25 line-through opacity-60"
                        : isHostMods
                          ? "border-fuchsia-300/70 bg-gradient-to-r from-fuchsia-600/45 to-fuchsia-500/25 ring-1 ring-fuchsia-300/40"
                          : isModOnly
                            ? "border-amber-300/70 bg-gradient-to-r from-amber-500/35 to-amber-400/20 ring-1 ring-amber-300/40"
                            : "border-primary/40 bg-white/5"
                    }`}
                  >
                    {(isModOnly || isHostMods) && (
                      <span className="mr-1 rounded bg-black/40 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white/90">
                        {isHostMods ? "Host+Mods" : "Mods"}
                      </span>
                    )}
                    {m.user_id ? (
                      <button
                        type="button"
                        onClick={() => setChatActionMenu({ userId: m.user_id, username: m.username })}
                        className="mr-1.5 font-semibold text-live-foreground hover:underline"
                        title={`Options for @${m.username}`}
                      >
                        @{m.username} <ActivityDot inline userId={m.user_id} />
                      </button>
                    ) : (
                      <span className="mr-1.5 font-semibold text-live-foreground">
                        @{m.username}
                      </span>
                    )}
                    {role && <span data-testid="chat-role-badge" title={role === "host" ? "Host of this show" : "Moderator of this show"} className={`mr-1.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 align-middle text-[9px] font-black uppercase tracking-wider ${role === "host" ? "bg-live text-live-foreground" : "bg-primary text-primary-foreground"}`}>{role === "mod" && <Shield className="h-2.5 w-2.5" />}{role === "host" ? "Host" : "Mod"}</span>}
                    <EarlyMemberMark userId={m.user_id} className="mr-1.5" />
                    {gifIdFromMessage(String(m.content)) ? <GifMessage compact content={String(m.content)} /> : <span className="break-words">
                      {parts.map((p, i) =>
                        p.startsWith("@") ? (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setChatActionMenu({ username: p.slice(1) })}
                            className="font-semibold text-primary hover:underline"
                          >
                            {p}
                          </button>
                        ) : (
                          <span key={i}>{p}</span>
                        ),
                      )}
                    </span>}
                    {m.created_at && <time dateTime={m.created_at} className="ml-1.5 whitespace-nowrap align-baseline text-[10px] tabular-nums text-white/45">{chatTime(m.created_at)}</time>}
                    {user && m.user_id && m.user_id !== user.id && (
                      <ReportDialog
                        targetType="message"
                        messageScope="live"
                        targetId={m.id}
                        targetLabel={`@${m.username}: ${String(m.content).slice(0, 60)}`}
                        trigger={
                          <button
                            className="ml-1.5 align-middle text-white/40 hover:text-white"
                            title="Report message"
                          >
                            <Flag className="inline h-2.5 w-2.5" />
                          </button>
                        }
                      />
                    )}
                    {user && m.user_id && m.user_id !== user.id && (
                      <UserActionsMenu
                        meId={user.id}
                        targetUserId={m.user_id}
                        targetUsername={m.username}
                        isStreamStaff={isStaff}
                        streamId={id}
                      />
                    )}
                    {!isModOnly && !isHostMods && (
                      <LiveCommentExtras
                        m={m}
                        parent={(m as any).reply_to_id ? messages.find((x) => x.id === (m as any).reply_to_id) : null}
                        extras={chatExtras}
                        isStaff={isStaff}
                        meId={meBlockedOrBanned ? undefined : user?.id}
                      />
                    )}
                  </div>
                );
              };

  // The message box, shared by the phone bar and the desktop chat panel. It always says which chat it posts to.
  const renderComposer = () => (
    <>
            <LiveComposerExtras extras={chatExtras} isStaff={isStaff} signedIn={!!user && !meBlockedOrBanned} />
            <form onSubmit={handleSend} className="relative flex gap-2">
              {isStaff && <LiveChatTools streamId={id} extras={chatExtras} isHost={!!isSeller}>
                <LiveNoteComposer notes={liveNotes} />
                <fieldset className="space-y-2 rounded-xl bg-muted p-3">
                  <legend className="text-sm font-semibold">Message audience</legend>
                  <div className="grid grid-cols-3 gap-1">
                    {(["public", "host_mods", "mods_only"] as const).map((audience) => <button key={audience} type="button" aria-pressed={chatAudience === audience} onClick={() => { setChatAudience(audience); setChatTab(audience === "public" ? "public" : "team"); }} className={`min-h-11 rounded-lg px-2 text-xs font-bold ${chatAudience === audience ? "bg-primary text-primary-foreground" : "bg-background text-foreground"}`}>{audience === "public" ? "Public Chat" : audience === "host_mods" ? "Host + team" : "Moderators only"}</button>)}
                  </div>
                </fieldset>
                {isSeller && <fieldset className="space-y-2 rounded-xl bg-muted p-3">
                  <legend className="text-sm font-semibold">Slow mode</legend>
                  <div className="grid grid-cols-5 gap-1">
                    {[0, 3, 5, 10, 30].map((seconds) => <button key={seconds} type="button" aria-pressed={Number(stream.chat_slow_mode_sec || 0) === seconds} onClick={async () => {
                      const { error } = await supabase.from("live_streams").update({ chat_slow_mode_sec: seconds }).eq("id", id);
                      if (error) { toast.error(error.message); return; }
                      setEditSlowMode(String(seconds));
                      await sendMsg(seconds === 0 ? "📌 Slow chat is off." : `📌 Chat is slowed by ${seconds} seconds.`, true, { isAnnouncement: true });
                    }} className={`min-h-11 rounded-lg text-xs font-bold ${Number(stream.chat_slow_mode_sec || 0) === seconds ? "bg-primary text-primary-foreground" : "bg-background text-foreground"}`}>{seconds === 0 ? "Off" : `${seconds}s`}</button>)}
                  </div>
                </fieldset>}
              </LiveChatTools>}
              {tagOpen && mentionSuggestions.length > 0 && (
                <div role="listbox" aria-label="People to tag" data-testid="mention-suggestions" className="absolute bottom-full left-0 right-12 z-20 mb-2 max-h-56 overflow-y-auto rounded-xl bg-card text-foreground shadow-xl ring-1 ring-border">
                  {mentionSuggestions.map((s, i) => (
                    <div key={s.person.id}>
                      {mentionSuggestions[i - 1]?.group !== s.group && <p className="px-3 pt-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{MENTION_GROUP_LABEL[s.group]}</p>}
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        onClick={() => { setInput(applyMention(input, s.person.username)); setTagOpen(false); setTagResults([]); }}
                        className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
                      >
                        <UserAvatar username={s.person.username} avatarUrl={s.person.avatar_url ?? null} size="xs" noLink />
                        <span className="min-w-0 truncate font-semibold">@{s.person.username}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input
                value={input}
                data-tour="chat"
                enterKeyHint="send"
                autoComplete="off"
                autoCorrect="off"
                inputMode="text"
                onChange={(e) => {
                  const v = e.target.value;
                  setInput(v);
                  const tag = chatAudience === "public" ? mentionQuery(v) : null;
                  if (tag !== null) {
                    setTagOpen(true);
                    loadFollowingForTags();
                    searchUsers(tag, setTagResults);
                  } else {
                    setTagOpen(false);
                    setTagResults([]);
                  }
                }}
                placeholder={
                  !user
                    ? "Sign in to chat"
                    : meBlockedOrBanned
                      ? "🚫 You're muted in this stream"
                      : chatAudience === "public" ? "Message everyone… use @ to tag" : "Private team message…"
                }
                disabled={!user || meBlockedOrBanned}
                className="min-h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 py-2.5 text-base text-white ring-1 ring-white/15 placeholder:text-white/50 outline-none focus:ring-primary/60 disabled:opacity-50"
              />
              {user && !meBlockedOrBanned && chatAudience === "public" && (
                <span className="[&_button]:text-white"><GifPicker onSend={(gifId) => void sendMsg(gifMessage(gifId), false, { audience: "public" })} /></span>
              )}
              <button
                type="submit"
                disabled={meBlockedOrBanned || !input.trim()}
                aria-label="Send message"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-1 ring-white/20 active:scale-90 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
    </>
  );

  return (
    <div
      data-mobile-host={mobileHost ? "true" : undefined}
      ref={roomRef}
      className="live-room relative h-dvh w-full overflow-hidden bg-black text-white"
      onTouchStart={showHostCameraEditor && !hostCameraPanelCollapsed ? undefined : onTouchStart}
      onTouchEnd={showHostCameraEditor && !hostCameraPanelCollapsed ? undefined : onTouchEnd}
    >
      {intlAck.modal}
      {meRemoved && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="removed-title" data-testid="removed-screen" className="fixed inset-0 z-[500] flex items-center justify-center bg-black/80 p-6 text-center backdrop-blur-2xl">
          <div className="max-w-sm rounded-2xl bg-card p-6 text-foreground shadow-2xl ring-1 ring-white/10">
            <Ban className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
            <h2 id="removed-title" className="mt-3 text-lg font-extrabold">{REMOVED_TITLE}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{REMOVED_BODY}</p>
            <Link to="/live" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground">Browse other live shows</Link>
          </div>
        </div>
      )}
      {stream && <MatureRoomGate streamId={stream.id} tags={stream.tcg_tags} isHost={!!isSeller} />}
      {stream && stream.mode === "show_off" && stream.status !== "ended" && <FlexSoundboard streamId={stream.id} isHost={!!isSeller} trigger={false} />}
      {stream && stream.mode === "show_off" && stream.status !== "ended" && isSeller && (
        <FlexVaultSpotlightPicker open={flexVaultOpen} onOpenChange={setFlexVaultOpen} onSpotlight={(sp) => { setHypeCard(sp); spotlightChanRef.current?.send({ type: "broadcast", event: "show", payload: sp }); }} />
      )}
      {!isSeller && intlAck.isIntl && (
        <div className="absolute left-2 right-2 top-14 z-40">
          <IntlWarningBanner
            buyerCountry={buyerCountry}
            sellerCountry={sellerCountry}
            variant="compact"
          />
        </div>
      )}
      {/* Video section. Buyers get a bounded box (nothing else is drawn on top of the chat or auction sections);
          the host and Flex rooms keep the full-screen picture. */}
      <div
        ref={videoAreaRef}
        data-live-section="video"
        className="absolute overflow-hidden bg-black"
        style={{ ...videoBoxStyle, ...(stream.mode === "show_off" ? { filter: flexFilterCss(stream.video_filter) } : {}) }}
        onClick={pickCameraAt}
        onPointerDown={startPan}
        onDoubleClick={
          !isSeller && (authorizedHlsUrl || hostRealtimeStagePreview)
            ? () => setAudioUnmuted((v) => !v)
            : undefined
        }
      >
        <div className={`h-full w-full ${zoomed ? "cursor-grab touch-none" : ""}`} style={zoomStyle} data-testid="video-zoom">
        {ended || paused ? <div role="status" className="flex h-full w-full items-center justify-center bg-background text-foreground"><p className="text-lg font-semibold">{ended ? 'Stream ended' : 'Stream paused'}</p></div> : isSeller && !usingObs ? (
          // Host's own preview (WebRTC / compositor canvas) — keep raw video
          <video
            ref={videoRef}
            playsInline
            muted
            // The mixed picture viewers receive is always shown whole to the host, so nothing they see is cut off
            // here and the camera outlines sit exactly on their cameras.
            className={`h-full w-full ${usingCompositor || cameraFit === "fit" ? "object-contain" : "object-cover"}`} />
        ) : shouldUseRealtimeStagePreview && hostRealtimeStagePreview ? (
          // Real-time host stage preview: this is the host's composited canvas
          // published through Calls, so viewers/co-hosts see the same production
          // layout immediately and never wait on a black/late HLS segment.
          <RemoteStreamVideo
            stream={hostRealtimeStagePreview.stream}
            onPlaybackState={setPlaybackState}
            muted={!audioUnmuted}
            className="h-full w-full bg-black object-contain"
            style={focusStyle ?? fillStyle ?? undefined}
          />
        ) : authorizedHlsUrl ? (
          // Public rooms use their manifest directly. Private Flex reaches this branch
          // only with an opaque grant whose media requests recheck current access.
          !isSeller && stream.is_private !== true ? (
            // Buyers of a public show watch through the one shared player, so the same connection carries on in the
            // floating window when they browse other pages. Private rooms and the host's own monitor stay on this page.
            <LiveVideoSlot
              streamId={stream.id}
              title={stream.title || "Live show"}
              hlsUrl={authorizedHlsUrl}
              keepWhenLeaving
              focus={focusTile ? { x: focusTile.x, y: focusTile.y, w: focusTile.w, h: focusTile.h } : null}
              className="h-full w-full"
              style={focusStyle ?? fillStyle ?? obsVideoStyle}
              onVideoMetrics={setObsMetrics}
              onPlaybackState={setPlaybackState}
              onStatus={onLiveStatus}
              muted={!audioUnmuted || meRemoved}
              audioOnly={audioOnly}
              onAudioOnlyChange={changeAudioOnly}
            />
          ) : (
          <LivePlayer
            ref={hlsVideoRef}
            hlsUrl={authorizedHlsUrl}
            hlsOnly={stream.is_private === true}
            className="h-full w-full"
            style={focusStyle ?? fillStyle ?? obsVideoStyle}
            onVideoMetrics={setObsMetrics}
            onPlaybackState={setPlaybackState}
            onStatus={onLiveStatus}
            muted={isSeller ? true : !audioUnmuted || meRemoved}
            onSoundBlocked={() => setAudioUnmuted(false)}
          />
          )
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/30 via-black to-live/30 px-6 text-center">
            {stream.is_private && (isSeller || isCohostParticipant) ? (
              <div role={privatePlaybackError ? 'alert' : 'status'} className="max-w-md rounded-2xl bg-background/80 p-5 text-sm text-foreground">
                {privatePlaybackError ?? 'Authorizing private playback…'}
              </div>
            ) : <Radio className="h-24 w-24 opacity-40" />}
          </div>
        )}
        </div>
      </div>

      {/* Tap to unmute — required because browsers block autoplay with sound */}
      {/* Only once a picture is really playing: before that it sat on top of the connecting / waiting message. */}
      {!ended && !paused && !isSeller && (authorizedHlsUrl || hostRealtimeStagePreview) && !audioUnmuted && playbackState === 'live' && (
        <button
          onClick={() => setAudioUnmuted(true)}
          className="absolute z-30 flex items-center justify-center bg-black/20 backdrop-blur-[2px]"
          style={videoBoxStyle}
          aria-label="Tap to unmute"
        >
          <span className="flex items-center gap-2 rounded-full bg-black/70 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
            Tap to unmute
          </span>
        </button>
      )}

      {/* Video controls: one bar inside the video section, never over the bid, Shout or Promote buttons. */}
      {!ended && (
        <div className="pointer-events-none absolute z-40" style={videoBoxStyle} data-live-section="video-controls">
          {!isSeller && secondTile && (
            <SecondCamera getVideo={getViewerVideo} tile={secondTile} mode={view.mode} area={videoArea} inset={view.inset}
              onInset={(inset) => setView({ ...view, inset })} onClose={() => setView({ ...view, mode: "single", second: null })} />
          )}
          {!isSeller && viewPanelOpen && (
            <BuyerViewPanel view={view} cameras={viewerCameras} onChange={setView} onReset={resetView} onClose={() => setViewPanelOpen(false)}
              fit={cameraFit} onFit={() => setCameraFit((f) => (f === "fit" ? "fill" : "fit"))} />
          )}
          <div
            className="pointer-events-auto absolute left-2 right-2 flex items-center gap-1.5"
            style={{ bottom: boxed || flexBoxed ? 8 : bottomPanelHeight + 8 }}
          >
            {!isSeller && viewerCameras.length > 0 && (
              <button type="button" onClick={() => setFocusKey(null)} aria-pressed={!focusTile}
                className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-bold ring-1 ring-white/20 backdrop-blur ${focusTile ? "bg-primary text-primary-foreground" : "bg-black/65 text-white"}`}>
                <IconAllCameras className="h-3.5 w-3.5" /> {focusTile ? "All cameras" : <span className="hidden sm:inline">All cameras</span>}
                <span className="sr-only">{focusTile ? " — back to the seller's layout" : ""}</span>
              </button>
            )}
            {!isSeller && viewerCameras.length > 0 && (
              <div role="group" aria-label="Cameras" className="no-scrollbar flex min-w-0 shrink items-center gap-1 overflow-x-auto rounded-full bg-black/65 p-1 ring-1 ring-white/20 backdrop-blur">
                {viewerCameras.map((camera) => (
                  <button key={camera.key} type="button" onClick={() => setFocusKey(camera.key)} aria-pressed={focusTile?.key === camera.key}
                    className={`min-h-9 shrink-0 rounded-full px-3 text-[11px] font-bold ${focusTile?.key === camera.key ? "bg-white text-black" : "text-white hover:bg-white/15"}`}>
                    {camera.name}
                  </button>
                ))}
              </div>
            )}
            {stream?.status === "live" && !!authorizedHlsUrl && !focusTile && !mobileHost && (
              <button
                type="button"
                onClick={() => setCameraFit((f) => (f === "fit" ? "fill" : "fit"))}
                className="min-h-9 shrink-0 rounded-full bg-black/65 px-3 text-[11px] font-bold text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/80"
                title={cameraFit === "fit" ? "Switch to fill (crop to fit screen)" : "Switch to fit (show full frame)"}
              >
                {cameraFit === "fit" ? "Fit" : "Fill"}
              </button>
            )}
            {buyerSections && (
              <button type="button" onClick={() => setViewPanelOpen((v) => !v)} aria-expanded={viewPanelOpen} data-testid="buyer-view-button" title="Your view: cameras, zoom and layout"
                className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-bold ring-1 ring-white/20 backdrop-blur ${view.mode !== "seller" || view.zoom > 1 ? "bg-primary text-primary-foreground" : "bg-black/65 text-white hover:bg-black/80"}`}>
                View{view.zoom > 1 ? ` ${Math.round(view.zoom * 100)}%` : ""}
              </button>
            )}
            {!isSeller && (!!authorizedHlsUrl || !!hostRealtimeStagePreview) && (
              <button type="button" onClick={togglePictureInPicture} aria-label="Picture in picture" title="Pop out video"
                className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/80">
                <IconPopOut className="h-4 w-4" />
              </button>
            )}
            {buyerSections && stream.is_private !== true && !!authorizedHlsUrl && (
              <Link to="/" title="Keep watching in a small window while you browse"
                aria-label="Browse and keep watching"
                className="flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-black/65 px-2.5 text-[11px] font-bold text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/80">
                <IconPip className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Browse &amp; watch</span>
              </Link>
            )}
            {buyerSections && (
              <button type="button" onClick={() => setViewerFull((v) => !v)} aria-pressed={viewerFull} aria-label={viewerFull ? "Exit full screen" : "Full screen video"} title={viewerFull ? "Exit full screen" : "Full screen video"}
                className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/80">
                {viewerFull ? <IconExitFull className="h-4 w-4" /> : <IconFull className="h-4 w-4" />}
              </button>
            )}
            {buyerSections && (
              <button type="button" onClick={() => toggleChat()} aria-pressed={showChat}
                aria-label={showChat ? "Hide chat" : "Show chat"}
                className="ml-auto flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-black/65 px-2.5 text-[11px] font-bold text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/80">
                <MessageCircle className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{showChat ? "Hide chat" : "Show chat"}</span>
                {!showChat && publicUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="public-unread">{publicUnread > 99 ? "99+" : publicUnread}</span>}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pinned card overlay (host scan → broadcast) */}
      {/* Pinned-card overlay removed — the AI Spotlight is the single source of truth for the scanned card. */}

      {remoteRole !== "off" && (
        <LiveRemoteBridge streamId={id} secret={stream.cf_whip_url ?? null} role={remoteRole} state={remoteState} onCommand={applyRemoteCommand}
          open={companionCamerasOpen} onOpenChange={setCompanionCamerasOpen} onTakeOver={takeOverBroadcast} />
      )}
      {/* Host broadcast notices: said plainly, never hidden, and they clear by themselves. */}
      <div data-live-section="host-notices" className="pointer-events-none absolute z-[45] flex flex-col items-center gap-1 px-2" style={{ top: 52, left: 0, right: sideW }}>
      {isSeller && companionMode && !ended && (companionNoteOpen ? (
        <div role="status" data-testid="companion-mode" className="pointer-events-auto w-full max-w-[26rem] rounded-2xl border border-primary/50 bg-black/85 p-2.5 text-xs text-white shadow-2xl backdrop-blur">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <p><strong>Companion Mode.</strong> Your other device is broadcasting. Run auctions, items and chat here; no second broadcast starts.</p>
            <button type="button" onClick={() => setCompanionNoteOpen(false)} aria-label="Hide this notice" className="shrink-0 rounded-full p-1 hover:bg-white/15"><X className="h-4 w-4" /></button>
          </div>
          <button type="button" onClick={takeOverBroadcast} className="mt-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-bold hover:bg-white/25">Broadcast from this device instead</button>
        </div>
      ) : (
        <button type="button" data-testid="companion-mode" onClick={() => setCompanionNoteOpen(true)} className="pointer-events-auto rounded-full border border-primary/50 bg-black/80 px-3 py-1 text-[11px] font-bold text-white backdrop-blur">Companion Mode</button>
      ))}
      {isSeller && usingCompositor && !ended && !paused && (hostStudio.publishState === "reconnecting" || hostStudio.lostSourceIds.length > 0 || hostStudio.cameraPaused) && (
        <div role="alert" className="pointer-events-auto w-full max-w-[30rem] rounded-2xl border border-amber-400/50 bg-black/85 p-3 text-xs text-white shadow-2xl backdrop-blur">
          {hostStudio.publishState === "reconnecting" && <p><strong>Your broadcast lost its connection.</strong> Reconnecting automatically — keep this page open. New bids are paused until your video is back. Earlier bids, orders and chat are safe, and the round timer keeps running.</p>}
          {hostStudio.lostSourceIds.length > 0 && <p className="mt-1 flex flex-wrap items-center gap-2"><span><strong>{hostFeedsDown ? "No camera is reaching your buyers." : "A camera or microphone stopped."}</strong> {hostFeedsDown ? "New bids are paused until one is back; earlier bids and orders are safe." : "Your other cameras, sound and chat keep running."} It reconnects by itself when the device is available.</span><button type="button" onClick={() => { setShowHostCameraEditor(true); setHostCameraPanelCollapsed(false); }} className="rounded-full bg-primary px-3 py-1 font-bold text-primary-foreground">Camera Manager</button></p>}
          {hostStudio.cameraPaused && <p className="mt-1 flex flex-wrap items-center gap-2"><span><strong>Camera paused.</strong> Viewers see a “Camera paused” screen; the show, chat and bidding continue.</span><button type="button" onClick={() => hostStudio.setCameraPaused(false)} className="rounded-full bg-primary px-3 py-1 font-bold text-primary-foreground">Resume camera</button></p>}
        </div>
      )}
      </div>
      {isSeller && usingCompositor && showHostCameraEditor && !ended && !showSettings && (
        <>
          {hostStudio.scene === "freeform" && <FreeformOverlay
            sources={hostStudio.sources}
            layouts={hostStudio.layouts}
            expandedId={hostStudio.expandedId}
            onInteractionStart={() => {}}
            onLayoutChange={(sid, patch) => hostStudio.setLayout(sid, patch)}
            onBringToFront={hostStudio.bringToFront}
            onSendToBack={hostStudio.sendToBack}
            onExpand={hostStudio.expandSource}
            onRemove={undefined}
            onToggleLock={hostStudio.toggleLock}
            onToggleVisible={undefined}
            onRename={hostStudio.renameSource}
            activeId={hostStudio.activeId}
            onSelect={hostStudio.setActiveId}
            box={videoBoxStyle}
          />}
          {hostCameraPanelCollapsed ? null : (
            <div className="absolute inset-x-3 top-16 z-50 max-h-[min(46dvh,28rem)] overflow-y-auto overscroll-contain rounded-2xl bg-card/95 p-3 text-foreground shadow-2xl backdrop-blur sm:left-auto sm:w-80" style={stream.mode === "show_off" && sideOn ? { right: sideW + 12 } : undefined}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Layout className="h-3.5 w-3.5" /> Cameras
                </p>
                <button
                  onClick={() => setHostCameraPanelCollapsed(true)}
                  className="rounded-md p-1 hover:bg-muted"
                  title="Collapse camera panel"
                >
                  <PanelRightClose className="h-4 w-4" />
                </button>
              </div>
              <CameraManager rows={hostCameraRows} spare={hostSpareCameras} error={hostStudio.error} errorDetail={hostStudio.errorDetail} allDown={hostFeedsDown} micNote={hostStudio.micNote}
                {...(typeof window !== "undefined" && window.self === window.top ? { detected: hostStudio.cameraDevices.length } : {})}
                onReconnect={hostStudio.reconnectSource} onReplace={hostStudio.replaceCamera} onRemove={(sid) => hostStudio.removeSource(sid)}
                onAdd={(deviceId) => hostStudio.addCamera(deviceId)} onDismissError={hostStudio.clearError} />
              {/* Flex only: every other camera this device offers, one tap each. Auction Live keeps its own list below. */}
              {stream.mode === "show_off" && hostStudioCameras.length > 0 && hostStudioCameras.length < 3 && hostSpareCameras.length > 0 && (
                <div data-testid="flex-spare-cameras" className="mb-2 space-y-1 rounded-lg border border-primary/40 bg-primary/10 p-2">
                  <p className="text-[11px] font-bold">{hostSpareCameras.length === 1 ? "1 more camera is connected" : `${hostSpareCameras.length} more cameras are connected`}</p>
                  {hostSpareCameras.map((d, i) => (
                    <button key={d.deviceId} type="button" disabled={startingHostCameras} onClick={() => void startHostCameras([d.deviceId])}
                      className="flex min-h-9 w-full items-center gap-1.5 rounded-md bg-primary px-2 text-left text-[11px] font-bold text-primary-foreground disabled:opacity-60">
                      <Plus className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">Add {sellerCameraName(d.label, hostStudioCameras.length + i + 1)}</span>
                    </button>
                  ))}
                </div>
              )}
              <BroadcastMeasurements read={hostStudio.readBroadcastStats} />
              <div className="mb-2 grid grid-cols-4 gap-1">
                {hostStudioScenes.map(({ id: sceneId, label, Icon }) => (
                  <button
                    key={sceneId}
                    onClick={() => hostStudio.setScene(sceneId)}
                    disabled={(sceneId === "split" || sceneId === "grid") && hostStudio.sources.length < 2}
                    aria-pressed={hostStudio.scene === sceneId}
                    className={`flex flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[9px] font-bold disabled:opacity-40 ${hostStudio.scene === sceneId ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                ))}
              </div>
              <p className="mb-2 text-[10px] text-muted-foreground">
                {hostStudio.sources.length < 2
                  ? "Split and Grid need two or more cameras. Add another camera below to use them."
                  : hostStudio.scene === "solo" ? "Solo shows one camera full screen. Tap a camera name below to choose it."
                  : hostStudio.scene === "split" ? "Split shows the chosen camera and the next one side by side. Tap a name to choose the left side."
                  : hostStudio.scene === "grid" ? "Grid shows every connected camera (up to nine)."
                  : "Move: drag a camera on the video to place it, drag its corner to resize."}
                {" "}Viewers see exactly this layout. Changing it never interrupts the auction, chat or broadcast.
              </p>
              <div className="mb-2 grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => {
                    if (hostStudio.sources.length === 0) void startHostCameras([]);
                    else void scanHostStudioCameras();
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg bg-muted px-2 py-2 text-[10px] font-bold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {hostStudio.sources.length === 0 ? "Start" : "Scan"}
                </button>
                <button
                  onClick={hostStudio.resetLayouts}
                  className="flex items-center justify-center gap-1 rounded-lg bg-muted px-2 py-2 text-[10px] font-bold"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Reset
                </button>
              </div>
              {pendingHostCameraIds.length > 0 && hostStudio.sources.length === 0 && (
                <button
                  onClick={() => startHostCameras()}
                  disabled={startingHostCameras}
                  className="mb-2 flex w-full items-center justify-center gap-1 rounded-lg bg-live px-2 py-2 text-[10px] font-extrabold text-live-foreground disabled:opacity-60"
                >
                  {startingHostCameras ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  Start selected cameras
                </button>
              )}
              {hostStudio.sources.length === 0 && pendingHostCameraIds.length === 0 && (
                <button
                  onClick={() => startHostCameras([])}
                  disabled={startingHostCameras}
                  className="mb-2 flex w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 py-2 text-[10px] font-extrabold text-primary-foreground disabled:opacity-60"
                >
                  {startingHostCameras ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  Start default camera
                </button>
              )}
              {hostStudio.cameraDevices.length > 0 && hostStudioCameras.length < 3 && (
                <div className="mb-2 max-h-24 overflow-y-auto rounded-lg bg-muted/40 p-1">
                  {hostStudio.cameraDevices.map((d, i) => {
                    const added =
                      !!d.deviceId &&
                      hostStudio.sources.some((s) => {
                        if (s.kind !== "camera") return false;
                        if (s.deviceId === d.deviceId) return true;
                        // Match by label only when source has no deviceId yet
                        // (default camera). Never match by groupId — different
                        // cams on one hub are still different cams.
                        if (!s.deviceId && !!d.label && s.label === d.label) return true;
                        return false;
                      });
                    return (
                      <button
                        key={`${d.deviceId || d.groupId || i}`}
                        disabled={added}
                        onClick={() => startHostCameras([d.deviceId])}
                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[10px] font-semibold disabled:opacity-50"
                      >
                        <Camera className="h-3 w-3" />
                        <span className="min-w-0 flex-1 truncate">
                          {d.label || `Camera ${i + 1}`}
                        </span>
                        {added && "Added"}
                      </button>
                    );
                  })}
                </div>
              )}
              {/* 🎙️ Microphone picker — host can choose which mic to use */}
              {hostStudio.audioDevices && hostStudio.audioDevices.length > 0 && (
                <div className="mb-2 rounded-lg bg-muted/40 p-1.5">
                  <div className="mb-1 flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
                    <Mic className="h-3 w-3" /> Microphone
                  </div>
                  <select
                    value={hostStudio.micDeviceId ?? ""}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      hostStudio.setMicDevice(v);
                      toast.success("Microphone switched");
                    }}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-[10px] font-semibold"
                  >
                    <option value="">System default</option>
                    {hostStudio.audioDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="space-y-1">
                {hostStudio.sources.map((s) => {
                  const confirming = pendingCameraRemovalId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center gap-1 rounded-lg p-1.5 ${confirming ? "bg-destructive/15 ring-1 ring-destructive" : "bg-background/70"}`}
                    >
                      {confirming ? (
                        <>
                          <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-destructive">
                            Remove {s.label}?
                          </span>
                          <button
                            onClick={() => removeHostStudioSource(s.id)}
                            className="rounded-md bg-destructive px-2 py-1 text-[10px] font-extrabold text-destructive-foreground"
                          >
                            Remove
                          </button>
                          <button
                            onClick={() => setPendingCameraRemovalId(null)}
                            className="rounded-md bg-muted px-2 py-1 text-[10px] font-bold"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => hostStudio.setActiveId(s.id)}
                            aria-pressed={hostStudio.activeId === s.id}
                            className={`min-w-0 flex-1 truncate rounded px-1 text-left text-[10px] font-bold ${hostStudio.activeId === s.id && hostStudio.scene !== "freeform" ? "text-primary" : ""}`}
                          >
                            {hostStudio.lostSourceIds.includes(s.id) ? "⚠ " : ""}{s.label}{hostStudio.activeId === s.id && hostStudio.scene !== "freeform" ? " · selected" : ""}
                          </button>
                          <button
                            onClick={() => hostStudio.toggleLock(s.id)}
                            className="rounded-md p-1 hover:bg-muted"
                            title={s.locked ? "Unlock" : "Lock"}
                          >
                            {s.locked ? (
                              <Lock className="h-3.5 w-3.5 text-amber-400" />
                            ) : (
                              <Unlock className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            onClick={() => removeHostStudioSource(s.id)}
                            className="rounded-md p-1 hover:bg-destructive/15"
                            title="Remove and release camera"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Cloudflare Calls multi-guest stage.
          In compositor mode, the host-positioned studio canvas is the single
          truth for what co-hosts/viewers see. Co-host guests keep only their
          own local control tile here so remote tiles don't duplicate or cover
          the host-positioned HLS/canvas view. */}
      {callShouldRun && !(isSeller && usingCompositor) && (
        <CoHostStage
          streamId={id}
          userId={user?.id}
          mode={isSeller ? "host-broadcast" : "local-only"}
          localStream={cfCall.localStream}
          localUsername={profile?.username || "you"}
          remotes={usingCompositor && !isSeller ? [] : cfCall.remotes}
          showLocal={!isSeller}
          audioOn={audioOn}
          videoOn={videoOn}
          onToggleAudio={() => {
            cfCall.toggleAudio();
            setAudioOn((v) => !v);
          }}
          onToggleVideo={() => {
            cfCall.toggleVideo();
            setVideoOn((v) => !v);
          }}
          onLeave={async () => {
            setCallJoined(false);
            if (cohostPreStream) {
              cohostPreStream.getTracks().forEach((t) => t.stop());
              setCohostPreStream(null);
            }
            if (!isSeller && isCohostParticipant && user) {
              await supabase
                .from("stream_collab_participants")
                .delete()
                .eq("stream_id", id)
                .eq("user_id", user.id);
              await supabase
                .from("stream_cohost_tracks")
                .delete()
                .eq("stream_id", id)
                .eq("user_id", user.id);
              toast.success("You left the collab");
            }
          }}
          onKickRemote={
            isSeller
              ? async (uid, uname) => {
                  if (!confirm(`Remove @${uname} from collab?`)) return;
                  await supabase
                    .from("stream_collab_participants")
                    .delete()
                    .eq("stream_id", id)
                    .eq("user_id", uid);
                  await supabase
                    .from("stream_cohost_tracks")
                    .delete()
                    .eq("stream_id", id)
                    .eq("user_id", uid);
                  await supabase
                    .from("stream_moderators")
                    .delete()
                    .eq("stream_id", id)
                    .eq("mod_user_id", uid);
                  toast.success(`Removed @${uname}`);
                }
              : undefined
          }
        />
      )}

      {/* Cohost "incoming-call → ready to go live" prompt. Shown when the
          invitee accepted while watching this live (they don't have to leave
          the page to flip their cockpit). Must be a real button so the
          getUserMedia call stays inside the user gesture. */}
      {isCohostParticipant && !callJoined && !ended && (
        <div className="absolute inset-x-3 top-16 z-50 mx-auto max-w-sm rounded-2xl bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-600 p-3 text-white shadow-2xl ring-2 ring-white/30 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/30">
              <Camera className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/85">
                You're on as co-host
              </p>
              <p className="text-xs font-extrabold">Tap to turn on your camera & mic</p>
            </div>
            <button
              onClick={async () => {
                if (!cohostPreStream) {
                  try {
                    const s = await navigator.mediaDevices.getUserMedia({
                      audio: true,
                      video: { width: 640, height: 480 },
                    });
                    setCohostPreStream(s);
                  } catch (e: any) {
                    const name = e?.name || "";
                    if (name === "NotAllowedError" || name === "SecurityError") {
                      toast.error(
                        "Camera/mic permission denied. Allow access in your browser settings and try again.",
                      );
                    } else if (name === "NotFoundError") {
                      toast.error("No camera or microphone found on this device.");
                    } else if (name === "NotReadableError") {
                      toast.error("Camera/mic is in use by another app. Close it and try again.");
                    } else {
                      toast.error(
                        `Could not access camera/mic: ${e?.message || name || "unknown error"}`,
                      );
                    }
                    return;
                  }
                }
                setCallJoined(true);
                setShowCohostCameraPanel(true);
              }}
              className="flex items-center gap-1 rounded-full bg-white px-3 py-2 text-xs font-extrabold text-emerald-700 shadow-lg hover:bg-white/90"
            >
              <Video className="h-3.5 w-3.5" /> Go live
            </button>
          </div>
        </div>
      )}

      {isCohostParticipant && callJoined && showCohostCameraPanel && !ended && (
        <div className="absolute inset-x-3 top-16 z-50 max-h-[38dvh] overflow-y-auto rounded-2xl bg-card/95 p-3 text-foreground shadow-2xl ring-1 ring-border/70 backdrop-blur sm:left-auto sm:w-80">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-extrabold">
              <Camera className="h-3.5 w-3.5" /> Co-host camera
            </p>
            <button
              onClick={() => setShowCohostCameraPanel(false)}
              className="rounded-md p-1 hover:bg-muted"
              title="Close camera panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {/* Quick controls — match the host cockpit: mic mute / cam toggle /
              flip front-back camera. These act on the co-host's published tracks only. */}
          <div className="mb-2 grid grid-cols-3 gap-1.5">
            <button
              onClick={() => {
                cfCall.toggleAudio();
                setAudioOn((v) => !v);
                toast.message(audioOn ? "Mic muted" : "Mic on");
              }}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[10px] font-extrabold ${audioOn ? "bg-muted" : "bg-destructive text-destructive-foreground"}`}
              title={audioOn ? "Mute mic" : "Unmute mic"}
            >
              {audioOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              {audioOn ? "Mute" : "Unmute"}
            </button>
            <button
              onClick={() => {
                cfCall.toggleVideo();
                setVideoOn((v) => !v);
              }}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[10px] font-extrabold ${videoOn ? "bg-muted" : "bg-destructive text-destructive-foreground"}`}
              title={videoOn ? "Camera off" : "Camera on"}
            >
              {videoOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
              {videoOn ? "Cam off" : "Cam on"}
            </button>
            <button
              onClick={() =>
                cfCall
                  .flipCamera()
                  .then((ok) =>
                    ok ? toast.success("Camera flipped") : toast.error("Could not flip camera"),
                  )
              }
              className="flex items-center justify-center gap-1 rounded-lg bg-primary px-2 py-2 text-[10px] font-extrabold text-primary-foreground"
              title="Flip front/back camera"
            >
              <SwitchCamera className="h-3.5 w-3.5" /> Flip
            </button>
          </div>
          <div className="mb-2 grid grid-cols-3 gap-1.5">
            <button
              onClick={() =>
                cfCall
                  .switchCamera(undefined, "user")
                  .then((ok) =>
                    ok
                      ? toast.success("Front camera active")
                      : toast.error("Could not switch camera"),
                  )
              }
              className="rounded-lg bg-muted px-2 py-2 text-[10px] font-bold"
            >
              Front
            </button>
            <button
              onClick={() =>
                cfCall
                  .switchCamera(undefined, "environment")
                  .then((ok) =>
                    ok
                      ? toast.success("Back camera active")
                      : toast.error("Could not switch camera"),
                  )
              }
              className="rounded-lg bg-muted px-2 py-2 text-[10px] font-bold"
            >
              Back
            </button>
            <button
              onClick={() => cfCall.refreshCameraDevices()}
              className="flex items-center justify-center gap-1 rounded-lg bg-muted px-2 py-2 text-[10px] font-bold"
            >
              <RefreshCw className="h-3 w-3" /> Scan
            </button>
          </div>
          <div className="space-y-1 rounded-xl bg-muted/35 p-1">
            {cfCall.cameraDevices.length === 0 ? (
              <p className="px-2 py-2 text-[10px] font-semibold text-muted-foreground">
                Allow camera access, then scan to list available cameras.
              </p>
            ) : (
              cfCall.cameraDevices.map((d, i) => (
                <button
                  key={d.deviceId || d.groupId || i}
                  onClick={() =>
                    cfCall
                      .switchCamera(d.deviceId)
                      .then((ok) =>
                        ok
                          ? toast.success(`${d.label || `Camera ${i + 1}`} active`)
                          : toast.error("Could not switch camera"),
                      )
                  }
                  className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[10px] font-semibold hover:bg-background/70"
                >
                  <Camera className="h-3 w-3 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{d.label || `Camera ${i + 1}`}</span>
                </button>
              ))
            )}
          </div>
          {cfCall.cameraZoomRange && (
            <div className="mt-2 rounded-xl bg-muted/35 p-2">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
                <span>Zoom / framing</span>
                <span>{cfCall.cameraZoom.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={cfCall.cameraZoomRange.min}
                max={cfCall.cameraZoomRange.max}
                step={cfCall.cameraZoomRange.step}
                value={cfCall.cameraZoom}
                onChange={(e) => cfCall.setCameraZoom(Number(e.currentTarget.value))}
                className="w-full accent-primary"
              />
            </div>
          )}
          <p className="mt-2 text-[10px] font-semibold text-muted-foreground">
            Your camera tile is local-only. Viewers always see the host stage output.
          </p>
          {cfCall.error && (
            <p className="mt-2 rounded-lg bg-destructive/15 px-2 py-1.5 text-[10px] font-semibold text-destructive">
              {cfCall.error}
            </p>
          )}
        </div>
      )}

      {/* Viewer-side overlay: only show when there is NO compositor stream.
          When the host runs the studio compositor, the HLS feed already contains
          every co-host tile baked-in at the host's chosen positions, so we must
          not re-render them as a floating overlay on top. */}
      {!isSeller && !isCohostParticipant && !usingCompositor && liveSource !== "webrtc" && viewerOverlayRemotes.length > 0 && (
        <CoHostStage
          streamId={id}
          mode="viewer"
          localStream={null}
          localUsername=""
          remotes={viewerOverlayRemotes}
          audioOn={true}
          videoOn={true}
          onToggleAudio={() => {}}
          onToggleVideo={() => {}}
          onLeave={() => {}}
          readOnly
        />
      )}

      {/* Host-side receive-only overlay: only for OBS mode (where the host has
          no studio canvas to fold cohosts into). With the in-app compositor the
          cohosts are added as external sources via addExternalStream and shown
          inside the studio preview, so this overlay would only get in the way. */}
      {isSeller &&
        usingObs &&
        !usingCompositor &&
        !callShouldRun &&
        hostViewerCall.remotes.length > 0 && (
          <CoHostStage
            streamId={id}
            userId={user?.id}
            mode="host-broadcast"
            localStream={null}
            localUsername=""
            remotes={hostViewerCall.remotes}
            audioOn={true}
            videoOn={true}
            onToggleAudio={() => {}}
            onToggleVideo={() => {}}
            onLeave={() => {}}
            readOnly
            onKickRemote={async (uid, uname) => {
              if (!confirm(`Remove @${uname} from collab?`)) return;
              await supabase
                .from("stream_collab_participants")
                .delete()
                .eq("stream_id", id)
                .eq("user_id", uid);
              await supabase
                .from("stream_cohost_tracks")
                .delete()
                .eq("stream_id", id)
                .eq("user_id", uid);
              await supabase
                .from("stream_moderators")
                .delete()
                .eq("stream_id", id)
                .eq("mod_user_id", uid);
              toast.success(`Removed @${uname}`);
            }}
          />
        )}
      {!isSeller && !ended && (
        <ViewerGiveawayJoin
          streamId={id}
          sellerId={stream?.seller_id || null}
          userId={user?.id || null}
          username={profile?.username || null}
          isFollower={isFollowingHost}
          isBuyer={isPastBuyer}
          onFollowed={() => setIsFollowingHost(true)}
          floating
        />
      )}
      <div data-testid="live-topbar" className={`live-topbar absolute left-0 right-0 top-0 ${mobileHost ? "z-50" : "z-10"} flex items-center justify-between gap-1.5 p-2 sm:p-3`}>

        <div className="flex min-w-0 items-center gap-1.5">
          <Link to="/live" onClick={() => liveSession.close()} data-testid="live-back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/50 backdrop-blur" aria-label="Back to live">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          {isStaff && !hostFocus && stream.mode !== "show_off" && (
            <button
              onClick={() => setShowPaymentLog(true)}
              className="hidden items-center gap-1 rounded-full bg-card/90 px-2 py-1 text-[10px] font-bold text-foreground shadow ring-1 ring-white/20 backdrop-blur hover:bg-card sm:flex"
              aria-label="Open payment activity log"
            >
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Payment
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ring-1 ring-white/20 backdrop-blur ${ended ? "bg-muted text-muted-foreground" : "bg-live text-live-foreground shadow-[0_0_12px_rgba(239,68,68,0.4)]"}`}
          >
            {!ended && <span className="h-1.5 w-1.5 live-pulse rounded-full bg-live-foreground" />}{" "}
            {ended ? 'ENDED' : paused ? 'PAUSED' : (isSeller && !usingObs ? hostStudio.publishing : playbackState === 'live') ? 'LIVE' : isSeller && !usingObs && hostStudio.publishState === 'reconnecting' ? 'RECONNECTING' : playbackState === 'failed' ? 'OFFLINE' : playbackState === 'reconnecting' ? 'RECONNECTING' : 'CONNECTING'}
          </div>
          {!ended && (
            <AnimatedViewerCount
              count={Math.max(viewerCount, liveViewers.length)}
              onClick={() => setShowViewerList(true)}
            />
          )}
          {isStaff && !hostFocus && !ended && stream.mode !== "show_off" && (
            <button
              onClick={() => { if (!showChat) chooseChatMode("compact"); switchChatTab("team"); }}
              data-testid="team-chat-button"
              className="flex items-center gap-1 rounded-full bg-primary/90 px-2 py-1 text-[10px] font-bold text-primary-foreground shadow ring-1 ring-white/20 backdrop-blur hover:bg-primary"
              aria-label="Open Private Team Chat"
            >
              <Shield className="h-3 w-3" /> Team
              {teamUnread > 0 ? (
                <span className="rounded-full bg-live px-1 text-[8px] font-bold text-live-foreground animate-pulse">
                  {teamUnread > 9 ? "9+" : teamUnread} new
                </span>
              ) : null}
            </button>
          )}
          {!ended && !mobileHost && <TopSupporterBadge streamId={id} />}
        </div>
        <div className="flex shrink-0 gap-1">
          {/* Mic toggle — host (compositor mode) mutes/unmutes all camera
              source audio; co-host (already on call) toggles their published
              mic. */}
          {!ended && isSeller && !mobileHost && usingCompositor && hostStudioCameras.length > 0 && (
            <button
              onClick={toggleHostMic}
              className={`rounded-full p-2 backdrop-blur ${hostMicMuted ? "bg-destructive" : "bg-emerald-600/80"}`}
              title={hostMicMuted ? "Unmute host mic" : "Mute host mic"}
              aria-label={hostMicMuted ? "Unmute microphone" : "Mute microphone"} aria-pressed={hostMicMuted}
            >
              {hostMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
          {!ended && isSeller && !mobileHost && usingCompositor && hostStudioCameras.length > 0 && hostStudio.publishing && (
            <HostSoundStatus issue={hostStudio.audioIssue} muted={hostMicMuted} getLevel={hostStudio.getMicLevel} onFix={hostStudio.fixAudio} />
          )}
          {/* Audio-Only for a weak connection: public shows sent from an outside encoder (the video service cannot send a browser-camera show's sound alone). Private rooms keep video. */}
          {!ended && !paused && !isSeller && authorizedHlsUrl && stream.is_private !== true && !(shouldUseRealtimeStagePreview && hostRealtimeStagePreview) && (audioOnly || liveSource === "hls") && (
            <button onClick={() => changeAudioOnly(!audioOnly)} aria-pressed={audioOnly} data-testid="viewer-audio-only"
              className={`rounded-full p-2 backdrop-blur ${audioOnly ? "bg-primary text-primary-foreground" : "bg-black/55"}`}
              title={audioOnly ? "Show video again" : "Audio-Only mode: listen without video on a weak connection"}
              aria-label={audioOnly ? "Turn off Audio-Only mode and show video" : "Turn on Audio-Only mode"}>
              <Headphones className="h-4 w-4" />
            </button>
          )}
          {/* Viewers keep one sound button for the whole show, so sound can be turned off and on again at any time. */}
          {!ended && !paused && !isSeller && (authorizedHlsUrl || hostRealtimeStagePreview) && audioUnmuted && (
            <button onClick={() => setAudioUnmuted(false)} className="rounded-full bg-black/55 p-2 backdrop-blur" title="Mute sound" aria-label="Mute sound" data-testid="viewer-mute">
              <Volume2 className="h-4 w-4" />
            </button>
          )}
          {!ended && isSeller && !mobileHost && usingCompositor && hostStudioCameras.length > 0 && (
            <>
              <button
                onClick={() => { const next = !hostStudio.cameraPaused; hostStudio.setCameraPaused(next); toast.message(next ? "Camera paused — viewers see a paused screen, the show stays live" : "Camera resumed"); }}
                aria-pressed={hostStudio.cameraPaused}
                aria-label={hostStudio.cameraPaused ? "Resume camera" : "Pause camera"}
                className={`rounded-full p-2 backdrop-blur ${hostStudio.cameraPaused ? "bg-destructive" : "bg-emerald-600/80"}`}
                title={hostStudio.cameraPaused ? "Resume camera" : "Pause camera (the show stays live)"}
              >
                {hostStudio.cameraPaused ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
              </button>
              <button
                onClick={async () => { if (await hostStudio.flipCamera()) toast.message("Camera switched"); }}
                aria-label="Switch between front and rear camera"
                className="rounded-full bg-white/15 p-2 backdrop-blur"
                title="Switch front / rear camera"
              >
                <SwitchCamera className="h-4 w-4" />
              </button>
            </>
          )}
          {!ended && !isSeller && isCohostParticipant && callJoined && (
            <button
              onClick={() => {
                cfCall.toggleAudio();
                setAudioOn((v) => !v);
              }}
              className={`rounded-full p-2 backdrop-blur ${audioOn ? "bg-emerald-600/80" : "bg-destructive"}`}
              title={audioOn ? "Mute mic" : "Unmute mic"}
            >
              {audioOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            </button>
          )}
          {!ended && (isSeller || isCohostParticipant) && (
            <button
              onClick={async () => {
                if (showSettings) setShowSettings(false);
                setHostCameraPanelCollapsed(false);
                if (isSeller) {
                  // If compositor not yet provisioned, set it up first so the
                  // editor panel actually has somewhere to render.
                  if (companionState !== "host") { if (companionMode) setCompanionCamerasOpen(true); return; }
                  if (!usingCompositor) {
                    if (switchingToBrowserCam) return;
                    await enableFlexCameraStudio();
                  }
                  openHostCameraControls();
                } else {
                  if (callJoined) {
                    setShowCohostCameraPanel((v) => !v);
                    void cfCall.refreshCameraDevices();
                    return;
                  }
                  // Cohost: capture camera+mic INSIDE the user-gesture handler so
                  // mobile Safari/Chrome don't reject getUserMedia. The hook then
                  // uses this pre-acquired stream instead of calling getUserMedia
                  // from a non-gesture useEffect.
                  if (!cohostPreStream) {
                    try {
                      const s = await navigator.mediaDevices.getUserMedia({
                        audio: true,
                        video: { width: 640, height: 480 },
                      });
                      setCohostPreStream(s);
                    } catch (e: any) {
                      const name = e?.name || "";
                      if (name === "NotAllowedError" || name === "SecurityError") {
                        toast.error(
                          "Camera/mic permission denied. Allow access in your browser settings and try again.",
                        );
                      } else if (name === "NotFoundError") {
                        toast.error("No camera or microphone found on this device.");
                      } else if (name === "NotReadableError") {
                        toast.error("Camera/mic is in use by another app. Close it and try again.");
                      } else {
                        toast.error(
                          `Could not access camera/mic: ${e?.message || name || "unknown error"}`,
                        );
                      }
                      return;
                    }
                  }
                  setCallJoined(true);
                  setShowCohostCameraPanel(true);
                }
              }}
              disabled={isSeller && !usingCompositor && switchingToBrowserCam}
              className="rounded-full bg-emerald-600/80 p-2 backdrop-blur disabled:opacity-60"
              title={usingCompositor ? "Open camera panel" : "Go on camera"}
            >
              {isSeller && !usingCompositor && switchingToBrowserCam ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
            </button>
          )}
          {hostTools && (
            <button type="button" onClick={() => setToolsOpen((v) => !v)} aria-expanded={toolsOpen} aria-label={koIncoming.requests.length > 0 ? `More tools, ${koIncoming.requests.length} KickOut requests waiting` : "More tools"} data-testid="host-tools-button" className="relative rounded-full bg-black/50 p-2 backdrop-blur">
              <MoreHorizontal className="h-4 w-4" />
              {koIncoming.requests.length > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-live ring-2 ring-black" />}
            </button>
          )}
          {/* Secondary tools: in the bar on wide screens, in one menu on a phone so the bar never runs off the screen. */}
          <div data-testid="host-tools" onClick={() => setToolsOpen(false)} className={hostTools ? (toolsOpen ? "host-tools-menu absolute right-2 top-12 z-[70] grid max-h-[70dvh] w-56 gap-1 overflow-y-auto rounded-2xl border border-white/15 bg-black/95 p-2 shadow-2xl" : "hidden") : "contents"}>
          {mobileHost && <button type="button" data-label={cameraFit === "fit" ? "Fit / Fill camera" : "Fill / Fit camera"} onClick={() => setCameraFit((f) => f === "fit" ? "fill" : "fit")} aria-label="Change camera Fit or Fill" className="min-h-11 rounded-lg bg-secondary p-2 text-secondary-foreground"><Layout className="h-4 w-4" /></button>}
          {mobileHost && usingCompositor && hostStudioCameras.length > 0 && <>
            <button type="button" data-label={hostMicMuted ? "Unmute microphone" : "Mute microphone"} onClick={toggleHostMic} aria-label={hostMicMuted ? "Unmute microphone" : "Mute microphone"} className="min-h-11 rounded-lg bg-secondary p-2 text-secondary-foreground">{hostMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</button>
            <button type="button" data-label={hostStudio.cameraPaused ? "Resume camera" : "Pause camera"} onClick={() => hostStudio.setCameraPaused(!hostStudio.cameraPaused)} aria-label={hostStudio.cameraPaused ? "Resume camera" : "Pause camera"} className="min-h-11 rounded-lg bg-secondary p-2 text-secondary-foreground"><Video className="h-4 w-4" /></button>
            <button type="button" data-label="Switch front / rear camera" onClick={async () => { if (await hostStudio.flipCamera()) toast.message("Camera switched"); }} aria-label="Switch between front and rear camera" className="min-h-11 rounded-lg bg-secondary p-2 text-secondary-foreground"><SwitchCamera className="h-4 w-4" /></button>
          </>}
          <button
            onClick={() => setShareOpen(true)}
              data-label="Share show"
            className="rounded-full bg-black/50 p-2 backdrop-blur"
          >
            <Share2 className="h-4 w-4" />
          </button>
          {isStaff && !ended && (
            <button
              onClick={() => setAnnOpen(true)}
              data-label="Announcement"
              className="rounded-full bg-accent/80 p-2 backdrop-blur"
              title="Post announcement"
            >
              <Megaphone className="h-4 w-4" />
            </button>
          )}
          {!ended && (isSeller || (!isSeller && stream.allow_collab_requests)) && (
            <button
              onClick={() => setShowCollabPanel(true)}
              data-label="Collab"
              className="rounded-full bg-fuchsia-600/80 p-2 backdrop-blur"
              title="Collab"
            >
              <Users2 className="h-4 w-4" />
            </button>
          )}
          {!ended && stream.mode !== "show_off" && (
            <button
              onClick={() => {
                if (isSeller) setQueueOpen((v) => !v);
                else setPrebidOpen(true);
              }}
              data-label="Pre-Bid queue"
              className="relative rounded-full bg-gradient-to-br from-fuchsia-600 to-purple-600 p-2 text-white shadow ring-1 ring-white/20 backdrop-blur active:scale-95"
              title={isSeller ? "Pre-Bid queue" : "Open Pre-Bid"}
              aria-label="Pre-Bid"
            >
              <Store className="h-4 w-4" />
              {prebidCount > 0 && (
                <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-amber-400 px-1 text-[9px] font-extrabold leading-[16px] text-black ring-2 ring-background">
                  {prebidCount}
                </span>
              )}
            </button>
          )}
          {(auctionLive || stream.current_item) && (
            <button
              onClick={() => setPinned((v) => !v)}
              data-label="Pin auction"
              data-tour="pin-item"
              className="rounded-full bg-black/50 p-2 backdrop-blur"
              title={pinned ? "Unpin auction" : "Pin auction"}
            >
              {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
            </button>
          )}
          {isSeller && !ended && (
            <button
              onClick={() => setShowSettings((v) => !v)}
              data-label="Show settings"
              className="rounded-full bg-black/50 p-2 backdrop-blur"
              title={stream.mode === "show_off" ? "Flex settings" : "Settings"}
            >
              <Settings className="h-4 w-4" />
            </button>
          )}
          {isSeller && !ended && (
            <button
              aria-label="K.O."
              onClick={() => setKoOpen(true)}
              data-label="K.O. viewers"
              title="K.O. — KickOut viewers to other live shows"
              className="relative rounded-full bg-gradient-to-br from-purple-600 via-fuchsia-600 to-blue-600 p-2 text-white shadow-[0_0_18px_rgba(168,85,247,0.7)] ring-1 ring-purple-300/40 hover:scale-105 transition-transform"
            >
              <Zap className="h-4 w-4" />
              {koIncoming.requests.length > 0 && (
                <span data-testid="ko-request-count" aria-label={`${koIncoming.requests.length} KickOut requests waiting`}
                  className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-live px-1 text-[9px] font-extrabold text-white">
                  {koIncoming.requests.length}
                </span>
              )}
              <span className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-1 text-[7px] font-extrabold tracking-wider text-white">
                K.O.
              </span>
            </button>
          )}
          {!isSeller && !ended && stream?.ko_accepts_requests && (
            <button
              onClick={() => setKoRequestOpen(true)}
              data-label="Request viewers"
              title="What is K.O.? Request a KickOut" aria-label="What is K.O.? Request a KickOut"
              className="rounded-full bg-gradient-to-br from-purple-600 to-blue-600 p-2 text-white shadow-[0_0_14px_rgba(168,85,247,0.5)]"
            >
              <Zap className="h-4 w-4" />
            </button>
          )}
          {isStaff && (
            <button
              onClick={() => setHideModsChat((v) => !v)}
              data-label="Mod messages"
              title={hideModsChat ? "Show mod messages" : "Hide mod messages"}
              className={`rounded-full p-2 backdrop-blur ${hideModsChat ? "bg-amber-500/30 text-amber-200 ring-1 ring-amber-300/50" : "bg-black/50 text-white"}`}
            >
              {hideModsChat ? <ShieldOff className="h-4 w-4" /> : <Shield className="h-4 w-4" />}
            </button>
          )}
          </div>
          <button
            onClick={() => toggleChat()}
            className="rounded-full bg-black/50 p-2 backdrop-blur"
          >
            {showChat ? <X className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* 🆕 Always-visible auction timer.
          When ≤5s remain (or sudden death), it bursts to the center of the screen and grows huge.
          When the round ends it animates back to its top-pill spot. */}
      {!ended && !mobileHost &&
        (() => {
          const dramatic = auctionLive && (remaining <= 5000 || stream.sudden_death_active);
          const wrapPos = dramatic
            ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
            : "left-1/2 top-14 -translate-x-1/2";
          return (
            <div
              data-tour="timer"
              className={`pointer-events-none absolute z-30 ${wrapPos} transition-all duration-500 ease-out`}
            >
              {auctionLive ? (
                <div
                  className={`flex items-center gap-2 rounded-full font-extrabold tabular-nums shadow-2xl ring-2 transition-all duration-500 ease-out ${
                    dramatic ? "px-8 py-5 text-6xl ring-4 scale-100" : "px-3 py-1.5 text-base"
                  } ${
                    stream.sudden_death_active
                      ? "bg-red-600 text-white ring-red-300 animate-pulse"
                      : snipeFlash
                        ? "bg-yellow-400 text-black ring-yellow-200"
                        : remaining <= 5000
                          ? "bg-orange-500 text-white ring-orange-200 animate-pulse"
                          : "bg-live text-live-foreground ring-white/30"
                  }`}
                >
                  {stream.sudden_death_active ? (
                    <Zap className={dramatic ? "h-12 w-12" : "h-4 w-4"} />
                  ) : (
                    <Timer className={dramatic ? "h-12 w-12" : "h-4 w-4"} />
                  )}
                  <span>{fmtRemaining(remaining)}</span>
                  {Number(stream.snipe_extends || 0) > 0 && !stream.sudden_death_active && (
                    <span
                      className={`rounded bg-black/30 ${dramatic ? "px-2 py-1 text-sm" : "ml-1 px-1.5 py-0.5 text-[9px]"}`}
                    >
                      +{stream.snipe_extends}/3 OT
                    </span>
                  )}
                  {stream.sudden_death_active && (
                    <span
                      className={`rounded bg-black/30 uppercase tracking-wider ${dramatic ? "px-3 py-1 text-base" : "ml-1 px-1.5 py-0.5 text-[9px]"}`}
                    >
                      Sudden Death
                    </span>
                  )}
                  {Number((stream as any).quick_start_remaining || 0) >= 0 &&
                    Number((stream as any).quick_start_quantity || 1) > 1 &&
                    !stream.sudden_death_active &&
                    !dramatic && (
                      <span className="ml-1 rounded bg-primary/30 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                        Slot{" "}
                        {Number((stream as any).quick_start_quantity || 1) -
                          Number((stream as any).quick_start_remaining || 0)}
                        /{Number((stream as any).quick_start_quantity || 1)}
                      </span>
                    )}
                </div>
              ) : stream.mode === "show_off" ? null : (
                <div className="flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white/80 shadow-md ring-1 ring-white/15 backdrop-blur">
                  {ended ? "Ended" : stream.current_item ? "Next item ready" : "Auction not started"}
                </div>
              )}
            </div>
          );
        })()}

      {/* Phones and upright tablets: the timed note sits by the show title, never inside the short chat strip. */}
      {stacked && (mobileHost || !pinned) && <div className="pointer-events-none absolute left-3 top-14 z-10 flex max-w-[65%] flex-col items-start gap-1">
        {mobileHost && pinned && <div data-testid="mobile-host-title" className="max-w-full rounded-lg bg-background/80 px-2 py-1 text-xs font-semibold text-foreground"><p className="truncate">{stream.title}</p><LiveMobileHostCard sellerId={stream.seller_id} showTrustBadges /></div>}
        <LiveNoteBanner variant="stage" from={stream.mode === "show_off" ? "host" : "seller"} notes={liveNotes} isStaff={isStaff} />
      </div>}
      {/* Title / auction notification overlay (pinnable) */}
      {pinned && !mobileHost && (
        <div
          // Only as wide as its words and never blurring the picture behind it: as a full-width blurred bar it
          // covered the merchandise across the top of the camera.
          data-testid="stage-title-card"
          className={`pointer-events-none absolute left-3 z-10 flex flex-col items-start ${auctionLive ? "top-28" : "top-14"}`} style={{ right: sideW + 12 }}
        >
          <div className="pointer-events-auto flex w-fit max-w-full items-center gap-2 rounded-lg bg-black/70 px-3 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{stream.title}</p>
              {stream.is_demo && <p className="text-xs font-semibold text-primary">Demo show · not a real broadcast</p>}
              <div className="mt-1">
                <LiveMobileHostCard sellerId={stream.seller_id} showTrustBadges />
              </div>
            </div>

            {Number((stream as any).total_promoted_amount || 0) > 0 && (
              <span
                title="Total promoted on this live"
                className="shrink-0 rounded-md bg-gradient-to-r from-orange-500 to-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white"
              >
                🔥 ${Number((stream as any).total_promoted_amount).toFixed(0)}
              </span>
            )}
            <PromotionCountdown activeUntil={(stream as any).promotion_active_until} />
            {(stream as any).free_promotion_until && <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-gold">Free boost <PromoCountdown endsAt={(stream as any).free_promotion_until} short /></span>}
            {stream.current_condition && (
              <span className="shrink-0 rounded-md bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                {stream.current_condition}
              </span>
            )}
            {auctionLive && !sectioned && (
              <div
                className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm font-extrabold tabular-nums transition ${snipeFlash ? "bg-yellow-400 text-black scale-110 ring-2 ring-yellow-200" : "bg-live text-live-foreground"}`}
              >
                <Timer className="h-4 w-4" /> {fmtRemaining(remaining)}
                {Number(stream.snipe_extends || 0) > 0 && (
                  <span className="ml-1 rounded bg-black/30 px-1 text-[9px]">
                    +{stream.snipe_extends}× OT
                  </span>
                )}
              </div>
            )}
          </div>
          {snipeFlash && (
            <div className="mt-1 animate-in zoom-in rounded-lg bg-yellow-400 px-3 py-1.5 text-center text-xs font-extrabold tracking-wide text-black shadow-lg">
              ⚡ OVERTIME +5s — last-second strike!
            </div>
          )}
          {stream.item_description && !sectioned && (
            <p className="pointer-events-auto mt-1 line-clamp-2 w-fit max-w-full rounded-lg bg-black/70 px-3 py-1 text-[11px]">
              {stream.item_description}
            </p>
          )}
          {stacked && <div className="mt-1 max-w-full"><LiveNoteBanner variant="stage" from={stream.mode === "show_off" ? "host" : "seller"} notes={liveNotes} isStaff={isStaff} /></div>}
          {stream.mode !== "show_off" && !sectioned ? (
            <p className="pointer-events-auto mt-1 inline-block rounded-lg bg-black/70 px-3 py-1 text-[10px]">
              📦 {stream.shipping_method || "Shipping"} —{" "}
              {shownShipCents > 0 ? (
                <span className="font-bold text-emerald-300">
                  {fmtMoney(shownShipCents / 100)}
                </span>
              ) : (
                <span className="font-bold text-amber-300">set by host</span>
              )}
            </p>
          ) : null}

          {auctionLive && stream.snipe_price && (
            <p className="mt-1 inline-block rounded-lg bg-yellow-500/90 px-3 py-1 text-[10px] font-extrabold text-black backdrop-blur">
              💸 SNIPE: hit {fmtMoney(Number(stream.snipe_price))} to win NOW
            </p>
          )}
          {auctionLive && stream.current_bidder_id && !sectioned && (
            <p className="mt-1 inline-block rounded-lg bg-primary/60 px-3 py-1 text-[10px] font-bold backdrop-blur">
              🥇 Winning bid: {fmtMoney(Number(stream.current_bid || 0))}
            </p>
          )}
          {/* 🆕 Currency selector */}
          <div className="pointer-events-auto mt-1 flex items-center gap-1">
            <Globe className="h-3 w-3 opacity-60" />
            <select
              value={viewerCurrency}
              onChange={(e) => saveCurrencyPref(e.target.value as Currency)}
              className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] outline-none backdrop-blur"
              title="Display currency (charges always in USD)"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {isSeller && !ended && (
            <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-bold text-white/80 ring-1 ring-white/15 backdrop-blur">
              <ClockIcon className="h-3 w-3" /> {safety.statusLabel} ·{" "}
              {stream.stream_type === "show_off" ? "Flex soft limits" : "Auction-friendly"}
            </div>
          )}
        </div>
      )}

      <AuctionHype live={auctionLive} remainingMs={remaining} currentBid={Number(stream?.current_bid || 0)} />
      {/* Winner banner — branded slam-in with shine + confetti rain */}
      {(auctionFinished || ended) && stream.winner_username && pinned && (
        <>
          <Confetti count={70} durationMs={2400} />
          <div className="owned-slam absolute left-1/2 top-20 z-30 w-[92%] max-w-md -translate-x-1/2">
            <div className="owned-glow rounded-2xl bg-card/80 p-[2px] backdrop-blur">
              <div className="rounded-2xl bg-gradient-to-br from-primary/95 via-primary to-accent p-4 text-center text-primary-foreground ring-1 ring-white/30">
                <Trophy className="winner-burst mx-auto h-9 w-9 drop-shadow" />
                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.2em] opacity-80">
                  Now Owned By
                </p>
                <p className="mt-0.5 winner-shine bg-clip-text text-xl font-extrabold tracking-tight text-transparent">
                  @{stream.winner_username}
                </p>
                <p className="text-xs font-semibold opacity-90">
                  Winning bid: {fmtMoney(Number(stream.winning_bid || 0))}
                </p>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Persistent "Latest Winner" pill — stays on screen until a new winner replaces it */}
      {(() => {
        // Pick the most recent winner across bid + giveaway + wheel.
        const candidates: { ts: number; label: string; sub?: string; kind: string }[] = [];
        const sLastBidUser = (stream as any)?.last_winner_username;
        const sLastBidAmt = Number((stream as any)?.last_winning_bid || 0);
        const sLastBidAt = (stream as any)?.last_winner_at
          ? new Date((stream as any).last_winner_at).getTime()
          : 0;
        if (sLastBidUser)
          candidates.push({
            ts: sLastBidAt,
            label: `@${sLastBidUser}`,
            sub: sLastBidAmt ? `${fmtMoney(sLastBidAmt)} bid` : "Bid winner",
            kind: "🏆",
          });
        const gWinner = activeGiveaway?.winner_username;
        const gAt = activeGiveaway?.drawn_at ? new Date(activeGiveaway.drawn_at).getTime() : 0;
        if (gWinner && activeGiveaway?.status === "complete")
          candidates.push({
            ts: gAt,
            label: `@${gWinner}`,
            sub: activeGiveaway.prize_label || "Gift winner",
            kind: "🎁",
          });
        const wWinner = wheel?.last_winner_username;
        const wAt = wheel?.last_winner_at ? new Date(wheel.last_winner_at).getTime() : 0;
        if (wWinner)
          candidates.push({
            ts: wAt,
            label: `@${wWinner}`,
            sub: wheel.last_winner_slot_label || "Wheel winner",
            kind: "🎡",
          });
        const latest = candidates.sort((a, b) => b.ts - a.ts)[0];
        // Don't double up with the big slam-in banner
        const slamming = (auctionFinished || ended) && stream.winner_username && pinned;
        if (!latest || slamming) return null;
        return (
          <div className="pointer-events-none absolute left-2 top-28 z-20">
            <div className="flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-extrabold text-white shadow-lg backdrop-blur ring-1 ring-white/15">
              <span>{latest.kind}</span>
              <span className="text-white">{latest.label}</span>
              {latest.sub && <span className="text-white/70 font-semibold">· {latest.sub}</span>}
            </div>
          </div>
        );
      })()}

      {/* Stream switcher */}
      {allStreams.length > 1 && !ended && !isSeller && (
        <>
          <button
            onClick={() => swipeStream(-1)}
            aria-label="Previous show" className="absolute left-2 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 backdrop-blur"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            onClick={() => swipeStream(1)}
            aria-label="Next show" className="absolute right-2 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 backdrop-blur"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Flex Live settings panel — host controls chat + co-hosts (no auction stuff) */}
      {isSeller && showSettings && !ended && stream.mode === "show_off" && (
        <div role="dialog" aria-label="Flex settings" className="absolute inset-x-2 z-[60] max-h-[55dvh] overflow-y-auto rounded-2xl bg-card/95 p-4 text-foreground shadow-2xl ring-1 ring-white/10 backdrop-blur" style={{ bottom: bottomPanelHeight + 8, right: sideW + 8 }}>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold">✨ Flex settings</p>
            <button type="button" aria-label="Close live settings" onClick={() => setShowSettings(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3">
            <button type="button" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground" onClick={() => {
              setShowSettings(false);
              if (companionState !== "host") { if (companionMode) setCompanionCamerasOpen(true); return; }
              if (flexNeedsCameraSetup) { if (!switchingToBrowserCam) void enableFlexCameraStudio(); return; }
              openHostCameraControls();
            }}><Camera className="h-4 w-4" />Camera settings</button>
            <p className="text-xs text-muted-foreground">Use the same camera controls as Auction Live: add or replace cameras, Solo, Split, Grid, move, resize and microphone selection.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={hostStudioCameras.length === 0} aria-pressed={!hostMicMuted} onClick={toggleHostMic} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-secondary px-2 text-xs font-bold text-secondary-foreground disabled:opacity-50">{hostMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{hostMicMuted ? "Unmute microphone" : "Mute microphone"}</button>
              <button type="button" onClick={() => { setShowSettings(false); setFlexFiltersOpen(true); }} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-secondary px-2 text-xs font-bold text-secondary-foreground"><Sparkles className="h-4 w-4" />Video filters</button>
              <button type="button" onClick={() => { setShowSettings(false); setFlexSoundRequest((n) => n + 1); }} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-secondary px-2 text-xs font-bold text-secondary-foreground"><Music2 className="h-4 w-4" />Soundboard</button>
              <button type="button" onClick={() => { setShowSettings(false); setFlexImmersive((v) => !v); }} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-secondary px-2 text-xs font-bold text-secondary-foreground"><IconFull className="h-4 w-4" />{flexImmersive ? "Show panels" : "Full screen"}</button>
            </div>
            <button
              onClick={() => {
                setShowSettings(false);
                setShowCollabPanel(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-fuchsia-500 to-violet-500 py-2.5 text-xs font-bold text-white"
            >
              <Users2 className="h-3.5 w-3.5" /> Manage co-hosts (add / remove collab)
            </button>
            <p className="text-[10px] text-muted-foreground">
              Removing a co-host kicks them off the video stage but does <b>not</b> ban them — they
              can still watch &amp; chat.
            </p>

            <label className="flex items-center justify-between rounded-lg border border-border/50 bg-muted/20 p-2.5 text-xs font-bold">
              <span>🎙️ Allow collab requests</span>
              <input
                type="checkbox"
                checked={!!stream.allow_collab_requests}
                onChange={async (e) => {
                  await supabase
                    .from("live_streams")
                    .update({ allow_collab_requests: e.target.checked })
                    .eq("id", id);
                }}
                className="h-4 w-4"
              />
            </label>
          </div>
        </div>
      )}

      {/* Extra quick-actions popup */}
      {extraOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setExtraOpen(false)}
        >
          <div
            className="relative w-full max-w-xs rounded-2xl bg-card p-4 text-foreground shadow-2xl ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setExtraOpen(false)}
              aria-label="Close"
              className="absolute right-2 top-2 rounded-full bg-muted/60 p-1 text-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            <p className="mb-3 flex items-center gap-1.5 text-sm font-bold">
              <Sparkles className="h-4 w-4" /> Extra
            </p>
            {mobileHost && <button type="button" onClick={() => { setExtraOpen(false); setMobileItemSetup(true); }} className="mb-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-secondary text-sm font-bold text-secondary-foreground"><Settings className="h-4 w-4" />Item setup</button>}
            {mobileHost && <button type="button" onClick={() => { setExtraOpen(false); void endLive(); }} className="mb-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-live text-sm font-bold text-live-foreground"><Square className="h-4 w-4" />End Live</button>}
            <div
              className={`grid gap-2 ${stream?.break_mode === "open" ? "grid-cols-3" : "grid-cols-2"}`}
            >
              <button
                onClick={() => {
                  quickLiveScan();
                  setExtraOpen(false);
                }}
                disabled={liveScanBusy}
                className="flex flex-col items-center justify-center gap-1 rounded-lg bg-accent py-3 text-[11px] font-bold text-accent-foreground active:scale-[0.98] disabled:opacity-60"
              >
                <Camera className="h-4 w-4" /> {liveScanBusy ? "Scanning…" : "Scan"}
              </button>
              <button
                onClick={() => {
                  setShowBreakPanel(true);
                  setExtraOpen(false);
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-pink-500 to-purple-500 py-3 text-[11px] font-bold text-white active:scale-[0.98]"
              >
                <Dice5 className="h-4 w-4" /> Break
              </button>
              {stream?.break_mode === "open" && (
                <button
                  onClick={async () => {
                    const next = !stream.break_force_visible;
                    setStream((prev: any) =>
                      prev ? { ...prev, break_force_visible: next } : prev,
                    );
                    await supabase
                      .from("live_streams")
                      .update({ break_force_visible: next })
                      .eq("id", id);
                    toast.success(
                      next
                        ? "Break grid pinned for viewers"
                        : "Viewers can collapse the break grid",
                    );
                    setExtraOpen(false);
                  }}
                  className="flex flex-col items-center justify-center gap-1 rounded-lg bg-card/70 py-3 text-[11px] font-bold text-foreground ring-1 ring-white/15 active:scale-[0.98]"
                >
                  {stream.break_force_visible ? (
                    <PinOff className="h-4 w-4" />
                  ) : (
                    <Pin className="h-4 w-4" />
                  )}
                  {stream.break_force_visible ? "Unpin" : "Pin"}
                </button>
              )}
              <button
                onClick={() => {
                  setShowWheelEditor(true);
                  setExtraOpen(false);
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-amber-500 to-rose-500 py-3 text-[11px] font-bold text-white active:scale-[0.98]"
              >
                <RotateCw className="h-4 w-4" /> Wheel
              </button>
              <button
                onClick={() => {
                  setGiveawayComposer(true);
                  setShowGiveaway(true);
                  setExtraOpen(false);
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 py-3 text-[11px] font-bold text-white active:scale-[0.98]"
              >
                <Gift className="h-4 w-4" /> Gift
              </button>
              <button
                disabled={!auctionLive}
                onClick={() => {
                  setSnipeOpen(true);
                  setExtraOpen(false);
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-yellow-500 to-amber-500 py-3 text-[11px] font-bold text-black active:scale-[0.98] disabled:opacity-40"
                title={auctionLive ? "Set buy-now snipe price" : "Available during auction"}
              >
                <Zap className="h-4 w-4" /> Snipe
              </button>
            </div>
          </div>
        </div>
      )}


      {isSeller && showSettings && !ended && stream.mode !== "show_off" && (
        <div className="absolute inset-x-2 bottom-24 z-[60] max-h-[55dvh] overflow-y-auto rounded-2xl bg-card/95 p-4 text-foreground shadow-2xl ring-1 ring-white/10 backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold">Item & Auction</p>
            <button type="button" aria-label="Close live settings" onClick={() => setShowSettings(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-2">
            <label className="block text-[11px] text-muted-foreground">
              Item name <span className="text-[10px] text-muted-foreground">(optional)</span>
              <input
                value={quickItem}
                onChange={(e) => setQuickItem(e.target.value)}
                maxLength={60}
                placeholder="Leave blank to auto-name by bid price"
                className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs font-bold text-foreground outline-none"
              />
            </label>
            {(quickItem.trim() || stream?.current_item) && (
              <div className="rounded-lg bg-primary/10 px-3 py-2 text-[11px] font-bold text-primary">
                Selected item: {quickItem.trim() || stream?.current_item}
              </div>
            )}
            <textarea
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              rows={2}
              placeholder="Item description"
              className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-muted-foreground">
                Bid Start ($)
                <input
                  type="number"
                  min="1"
                  value={editStartPrice}
                  onChange={(e) => setEditStartPrice(e.target.value)}
                  placeholder="1"
                  className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                />
              </label>
              <label className="block text-[11px] text-muted-foreground">
                Buy Now ($)
                <input
                  type="number"
                  min="1"
                  value={quickBuyNow}
                  onChange={(e) => setQuickBuyNow(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                />
              </label>
              <label className="block text-[11px] text-muted-foreground">
                Bid timer (seconds)
                <select
                  value={editTimerSec}
                  onChange={(e) => setEditTimerSec(e.target.value)}
                  className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                >
                  <option value="5">5s</option>
                  <option value="10">10s</option>
                  <option value="15">15s</option>
                  <option value="20">20s</option>
                  <option value="30">30s</option>
                  <option value="60">60s</option>
                </select>
              </label>

            </div>

            {/* 📦 Shipping — Shippo-guideline based: weight + preset auto-prices */}
            <div className="rounded-lg border border-border/50 bg-muted/20 p-2.5 space-y-2">
              <p className="text-[11px] font-bold text-foreground">📦 Shipping</p>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] text-muted-foreground">
                  Item weight
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={editWeight}
                    onChange={(e) => setEditWeight(e.target.value)}
                    placeholder="e.g. 4"
                    className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                  />
                </label>
                <label className="block text-[11px] text-muted-foreground">
                  Unit
                  <select
                    value={editWeightUnit}
                    onChange={(e) => setEditWeightUnit(e.target.value as "oz" | "lbs")}
                    className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                  >
                    <option value="oz">oz</option>
                    <option value="lbs">lbs</option>
                  </select>
                </label>
              </div>

              {(() => {
                const startVal = Number(editStartPrice) || 0;
                const qty = Math.max(1, Number(editQuantity) || 1);
                const weightOz =
                  editWeightUnit === "lbs"
                    ? (Number(editWeight) || 0) * 16
                    : Number(editWeight) || 0;
                const forceBubble = !liveEnvelopeAllowed;
                // Auto-pick preset based on price / quantity / weight
                const autoKey: ShippingPresetKey =
                  forceBubble
                    ? weightOz > 8 ? "small_box" : "bubble"
                    : qty <= 2
                      ? "stamp"
                      : qty <= 4
                        ? "pwe"
                        : weightOz > 8
                          ? "small_box"
                          : "bubble";
                if (!shipPresetManualRef.current && autoKey !== editShipPreset) {
                  setTimeout(() => {
                    if (shipPresetManualRef.current) return;
                    setEditShipPreset(autoKey);
                    const ap = SHIPPING_PRESETS[autoKey];
                    setEditShipMethod(ap.label);
                    const autoPrice =
                      ap.flatRate && ap.flatPriceUsd != null
                        ? ap.flatPriceUsd
                        : Number(
                            estimateShippingAndImportFees({
                              subtotal: startVal,
                              weightOz: ap.weightOz,
                              quantity: qty,
                            }).shipping.toFixed(2),
                          );
                    setEditShipPrice(String(autoPrice));
                  }, 0);
                }
                return (
                  <>
                    <LivePackagePicker method={editShipMethod} onlyRawCards={liveOnlyRawCards} startValueCents={livePackageValueCents} onPick={applyLivePackage} />
                    <div className="space-y-1">
                      <p className="text-[11px] font-bold text-foreground">​</p>
                      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-background/40 p-1.5">
                        <label className="flex cursor-pointer items-center gap-1 rounded-md bg-muted px-2 py-1 text-[10px] font-bold text-foreground">
                          <input
                            type="checkbox"
                            checked={!!stream?.sudden_death_enabled}
                            onChange={async (e) => {
                              await supabase
                                .from("live_streams")
                                .update({ sudden_death_enabled: e.target.checked })
                                .eq("id", id);
                            }}
                            className="h-3 w-3 accent-rose-500"
                          />
                          💀 SD
                        </label>
                        <label className="flex cursor-pointer items-center gap-1 rounded-md bg-muted px-2 py-1 text-[10px] font-bold text-foreground">
                          <input
                            type="checkbox"
                            checked={editVoiceEnabled}
                            onChange={(e) => setEditVoiceEnabled(e.target.checked)}
                            className="h-3 w-3 accent-emerald-500"
                          />
                          🎙️ Voice
                        </label>
                        <span className="text-[10px] font-bold text-muted-foreground">Pkg</span>
                        <select
                          value={editShipPreset}
                          onChange={async (e) => {
                            const key = e.target.value as ShippingPresetKey;
                            shipPresetManualRef.current = true;
                            setLiveShipTouched((n) => n + 1);
                            setEditShipPreset(key);
                            const p = SHIPPING_PRESETS[key];
                            const auto =
                              p.flatRate && p.flatPriceUsd != null
                                ? p.flatPriceUsd
                                : Number(
                                    estimateShippingAndImportFees({
                                      subtotal: startVal,
                                      weightOz: p.weightOz,
                                      quantity: Number(editQuantity) || 1,
                                    }).shipping.toFixed(2),
                                  );
                            setEditShipMethod(p.label);
                            setEditShipPrice(String(auto));
                            // Push immediately so viewers see the new price/method without waiting on the debounce
                            await supabase
                              .from("live_streams")
                              .update({ shipping_price: auto, shipping_method: p.label })
                              .eq("id", id);
                          }}
                          className="rounded-md bg-input px-2 py-1 text-[10px] font-bold text-foreground outline-none"
                        >
                          {(["stamp", "pwe", "bubble", "small_box"] as ShippingPresetKey[]).map(
                            (k) => {
                              const icon =
                                k === "stamp"
                                  ? "📮"
                                  : k === "pwe"
                                    ? "✉️"
                                    : k === "bubble"
                                      ? "📦"
                                      : "📫";
                              const short =
                                k === "stamp"
                                  ? "Stamp"
                                  : k === "pwe"
                                    ? "PWE"
                                    : k === "bubble"
                                      ? "Bubble"
                                      : "Box";
                              const price = presetEstimatedPriceUsd(k, {
                                subtotal: startVal,
                                quantity: Number(editQuantity) || 1,
                              });
                              return (
                                <option
                                  key={k}
                                  value={k}
                                  disabled={(k === "stamp" || k === "pwe") && forceBubble}
                                >
                                  {`${icon} ${short} · ${presetCapacityLabel(k)} · $${price.toFixed(2)}`}
                                </option>
                              );
                            },
                          )}
                        </select>
                        <span className="ml-auto rounded-md bg-emerald-500/20 px-2 py-1 text-[10px] font-bold text-emerald-300">
                          Ship ${sellerShipUsd.toFixed(2)} auto
                        </span>
                      </div>
                    </div>
                    {forceBubble && (
                      <p className="text-[10px] text-amber-300">
                        ⚠️ Only eligible raw cards under $20 may use an envelope. Other items need tracked shipping.
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block text-[11px] text-muted-foreground">
                        Shipping price ($) <span className="text-emerald-400">· saved</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editShipPrice}
                          onChange={(e) => { shipPresetManualRef.current = true; setLiveShipTouched((n) => n + 1); setEditShipPrice(e.target.value); }}
                          placeholder="0.00"
                          className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                        />
                      </label>
                      <label className="block text-[11px] text-muted-foreground">
                        Method label
                        <input
                          value={editShipMethod}
                          onChange={(e) => { shipPresetManualRef.current = true; setLiveShipTouched((n) => n + 1); setEditShipMethod(e.target.value); }}
                          placeholder="e.g. USPS Ground"
                          className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs text-foreground outline-none"
                        />
                      </label>
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      Weight: {weightOz.toFixed(1)} oz · Your shipping is saved and used for every sale and
                      every future show until you change it. Changes apply to new sales only. If a label
                      costs more than the buyer paid because of the package you send, the difference is
                      your responsibility.
                    </p>
                  </>
                );
              })()}
            </div>

            {/* 🆕 Quantity — N total slots, one winner per round */}
            <label className="block text-[11px] text-muted-foreground">
              Quantity available (slots)
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={editQuantity}
                  onChange={(e) => setEditQuantity(e.target.value)}
                  className="w-20 rounded-lg bg-input px-3 py-2 text-sm font-bold outline-none"
                />
                <span className="text-[10px] text-muted-foreground">
                  Multiple winners — each round picks one buyer until all slots are sold.
                </span>
              </div>
              {Number((stream as any).quick_start_remaining || 0) > 0 && (
                <p className="mt-1 text-[10px] font-bold text-primary">
                  ⏭ {(stream as any).quick_start_remaining} slot(s) remaining
                </p>
              )}
            </label>

            {/* 🆕 Voice trigger toggle + phrase */}
            <div className="rounded-lg border border-border/50 bg-muted/20 p-2.5">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  🎙️ Voice trigger
                  {voiceListening && (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                      LISTENING
                    </span>
                  )}
                </span>
                <input
                  type="checkbox"
                  checked={editVoiceEnabled}
                  onChange={(e) => setEditVoiceEnabled(e.target.checked)}
                  className="h-4 w-4"
                />
              </label>
              <p className="mt-1 text-[10px] text-muted-foreground">
                Hands-free auction control. Active trigger:{" "}
                <b>{voicePhrase || "your custom word"}</b>, plus "start", "sold", "extend", "end
                live".
              </p>
              {queueVoiceItems.length > 0 && (
                <p className="mt-1 rounded-md bg-fuchsia-500/10 px-2 py-1 text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-300">
                  🎯 {queueVoiceItems.length} per-card trigger{queueVoiceItems.length === 1 ? "" : "s"} loaded from your Pre-B queue:{" "}
                  {queueVoiceItems.slice(0, 5).map((q) => `"${q.voice_trigger}"`).join(", ")}
                  {queueVoiceItems.length > 5 ? "…" : ""}
                </p>
              )}
              <input
                value={editVoicePhrase}
                onChange={(e) => setEditVoicePhrase(e.target.value)}
                placeholder="Type your magic word…"
                className="mt-2 w-full rounded-md bg-input px-2 py-1.5 text-xs outline-none"
              />
              {!voice.supported && editVoiceEnabled && (
                <p className="mt-1 text-[10px] font-bold text-amber-400">
                  ⚠ Voice not supported in this browser (try Chrome on desktop or Android). Manual
                  buttons still work.
                </p>
              )}
              <button
                onClick={saveAuctionDefaults}
                className="mt-2 w-full rounded-md bg-card-foreground/10 py-1.5 text-[11px] font-bold"
              >
                💾 Save voice & quantity
              </button>
            </div>

            {/* 🆕 Sudden Death config */}
            <div className="rounded-lg border border-border/50 bg-muted/20 p-2.5">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5">💀 Sudden Death</span>
                <input
                  type="checkbox"
                  checked={!!stream?.sudden_death_enabled}
                  onChange={async (e) => {
                    await supabase
                      .from("live_streams")
                      .update({ sudden_death_enabled: e.target.checked })
                      .eq("id", id);
                  }}
                  className="h-4 w-4"
                />
              </label>
              <p className="mt-1 text-[10px] text-muted-foreground">
                When ON, late bids extend the timer up to N times.
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-[10px] text-muted-foreground">
                  Max triggers
                  <input
                    type="number"
                    min={1}
                    max={10}
                    defaultValue={stream?.sudden_death_max_triggers ?? 3}
                    onBlur={async (e) => {
                      const v = Math.max(1, Math.min(10, Number(e.target.value) || 3));
                      await supabase
                        .from("live_streams")
                        .update({ sudden_death_max_triggers: v })
                        .eq("id", id);
                    }}
                    className="mt-1 w-full rounded-md bg-input px-2 py-1.5 text-xs font-bold outline-none"
                  />
                </label>
                <label className="text-[10px] text-muted-foreground">
                  Sec added per bid
                  <input
                    type="number"
                    min={1}
                    max={30}
                    defaultValue={stream?.sudden_death_seconds_added ?? 5}
                    onBlur={async (e) => {
                      const v = Math.max(1, Math.min(30, Number(e.target.value) || 5));
                      await supabase
                        .from("live_streams")
                        .update({ sudden_death_seconds_added: v })
                        .eq("id", id);
                    }}
                    className="mt-1 w-full rounded-md bg-input px-2 py-1.5 text-xs font-bold outline-none"
                  />
                </label>
              </div>
            </div>

            {/* 🆕 Auction reveal mode — auto-pop a wheel/break when someone wins */}
            <div className="rounded-lg border border-border/50 bg-muted/20 p-2.5">
              <p className="flex items-center gap-1.5 text-xs font-bold">🎁 Winner reveal</p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                When this auction ends with a winner, auto-pop:
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1">
                {(
                  [
                    { v: "none", label: "None" },
                    { v: "wheel", label: "🎡 Wheel" },
                    { v: "break", label: "🎲 Break" },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={async () => {
                      setEditRevealMode(o.v);
                      await supabase
                        .from("live_streams")
                        .update({ auction_reveal_mode: o.v } as any)
                        .eq("id", id);
                    }}
                    className={`rounded-md py-1.5 text-[11px] font-bold ${editRevealMode === o.v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => startAuction()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-xs font-bold text-primary-foreground"
            >
              <Play className="h-3.5 w-3.5" /> {auctionLive ? "Restart Auction" : "Start Auction"}
            </button>

            {/* OBS Connect Hub — one-tap profile download + copy */}
            {externalEncoderShow && (
              <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-[11px]">
                <p className="mb-1 flex items-center gap-1.5 font-bold text-primary">
                  <Radio className="h-3.5 w-3.5" /> OBS Connect Hub
                </p>
                <p className="mb-2 text-muted-foreground">
                  {OBS_SWITCH_BLOCKER}
                </p>
                {obsEvidenceApplies && (
                  <p role="status" className="mb-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 font-semibold text-amber-700 dark:text-amber-300">
                    {OBS_EVIDENCE_SHORT} {obsEvidenceAck ? "You acknowledged this for this show." : "Not acknowledged yet — auctions are blocked."}{" "}
                    <button type="button" onClick={() => setObsGateOpen(true)} className="underline">Read the notice</button>
                  </p>
                )}
                <Button variant="secondary" size="sm" disabled title={OBS_SWITCH_BLOCKER}>Browser handoff unavailable</Button>
                {['scheduled', 'paused'].includes(stream.status) && <Button className="mt-2 w-full" onClick={confirmObsActivation} disabled={activatingObs}>
                  <Radio className="h-4 w-4" /> {activatingObs ? 'Checking OBS…' : 'Check OBS & activate'}
                </Button>}
                <div className="mb-2 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      nav({ to: "/obs-hub" });
                    }}
                    className="flex items-center justify-center gap-1 rounded bg-primary px-2 py-1.5 text-[10px] font-bold text-primary-foreground"
                  >
                    📥 Fixed OBS Hub
                  </button>
                  <button
                    onClick={async () => {
                      if (!stream.cf_rtmps_url || !stream.cf_stream_key) {
                        console.warn("Missing stream key");
                        return toast.error("OBS credentials are not ready yet");
                      }
                      await navigator.clipboard.writeText(
                        `Server: ${stream.cf_rtmps_url}\nStream Key: ${stream.cf_stream_key}`,
                      );
                      toast.success("Server + key copied");
                    }}
                    className="flex items-center justify-center gap-1 rounded bg-muted px-2 py-1.5 text-[10px] font-bold"
                  >
                    📋 Copy both
                  </button>
                </div>
                <p className="mb-2 text-muted-foreground">
                  Or paste manually into OBS → Settings → Stream → Service "Custom":
                </p>
                <div className="space-y-2">
                  <div>
                    <p className="mb-0.5 font-semibold">Server (RTMPS URL)</p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-[10px]">
                        {stream.cf_rtmps_url}
                      </code>
                      <button
                        onClick={() => {
                          if (!stream.cf_rtmps_url) return toast.error("Server URL is not ready yet");
                          navigator.clipboard.writeText(stream.cf_rtmps_url);
                          toast.success("Copied");
                        }}
                        className="rounded bg-muted px-2 py-1"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-0.5 font-semibold">Fallback Server (RTMP URL)</p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-[10px]">
                        {stream.cf_rtmps_url
                          ? String(stream.cf_rtmps_url)
                              .replace(/^rtmps:\/\//, "rtmp://")
                              .replace(":443/", ":1935/")
                          : ""}
                      </code>
                      <button
                        onClick={() => {
                          if (!stream.cf_rtmps_url) return toast.error("Server URL is not ready yet");
                          const fallback = String(stream.cf_rtmps_url || "")
                            .replace(/^rtmps:\/\//, "rtmp://")
                            .replace(":443/", ":1935/");
                          navigator.clipboard.writeText(fallback);
                          toast.success("Fallback copied");
                        }}
                        className="rounded bg-muted px-2 py-1"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-0.5 font-semibold">Stream Key</p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-[10px]">
                        {stream.cf_stream_key
                          ? "••••••••" + String(stream.cf_stream_key).slice(-6)
                          : ""}
                      </code>
                      <button
                        onClick={() => {
                          if (!stream.cf_stream_key) {
                            console.warn("Missing stream key");
                            return toast.error("Stream key is not ready yet");
                          }
                          navigator.clipboard.writeText(stream.cf_stream_key);
                          toast.success("Stream key copied");
                        }}
                        className="rounded bg-muted px-2 py-1"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Keep this private. Anyone with this key can broadcast to your stream.
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[10px] text-muted-foreground">
                  Recommended: 1080p · 30fps · 4500 kbps · Keyframe 2s · x264.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Auction notification feed (separate from chat, pinnable) */}
      {pinned && messages.some((m) => m.is_system && !m.is_announcement && !hiddenSysIds.has(m.id)) && (
        <div className="pointer-events-none absolute top-32 z-10 flex max-h-[28dvh] w-56 flex-col items-end gap-1 overflow-hidden" style={{ right: sideW + 12 }}>
          {messages
            .filter((m) => m.is_system && !m.is_announcement && !hiddenSysIds.has(m.id))
            .slice(-5)
            .map((m) => (
              <div
                key={m.id}
                className="rounded-lg bg-primary/60 px-2.5 py-1 text-[11px] text-white backdrop-blur"
              >
                <Sparkles className="mr-1 inline h-3 w-3" />
                {m.content}
              </div>
            ))}
        </div>
      )}

      {/* Viewer giveaway/appreciation entry UI removed to keep bidding controls clear. */}

      {/* 📢 Announcements — pinned to TOP, above the chat. Live-ticks the giveaway timer. */}
      {(() => {
        // A giveaway announcement is only valid while the giveaway is OPEN and
        // its end time is still in the future. The moment the timer hits 0 (or
        // status moves to drawing/complete), this flips false and the bar is
        // unmounted immediately on the next 1s tick.
        const endsAtMs = activeGiveaway?.ends_at
          ? new Date(activeGiveaway.ends_at).getTime()
          : 0;
        const givyOpen =
          activeGiveaway?.status === "open" && endsAtMs > 0 && endsAtMs > now;
        const activeGivyAnn = givyOpen
          ? {
              id: `givy-${activeGiveaway.id}`,
              username: sellerUsername || "host",
              content: `APPRECIATION 🎁 click to join · ${activeGiveaway.prize_label || activeGiveaway.title || "Gift"}`,
            }
          : null;
        const isGivyAnnouncement = (content: string) =>
          /APPRECIATION|Appreciation #|\bgivy\b|\bgiveaway\b|🎁/i.test(content);
        // Always strip giveaway-style chat announcements once the giveaway is
        // not actively open — even if they were inserted as manual announcements.
        const latestManualAnn = messages
          .filter(
            (m) =>
              m.is_announcement &&
              !dismissedAnnouncementIds.has(m.id) &&
              !isGivyAnnouncement(String(m.content || "")),
          )
          .slice(-1);
        const annMsgs = activeGivyAnn
          ? dismissedAnnouncementIds.has(activeGivyAnn.id)
            ? []
            : [activeGivyAnn]
          : latestManualAnn;
        if (annMsgs.length === 0) return null;
        return (
          <div
            className={`pointer-events-none absolute left-1/2 z-20 flex w-[60%] max-w-2xl min-w-[260px] -translate-x-1/2 flex-col items-stretch gap-1.5 ${auctionLive ? "top-48" : "top-36"} sm:w-[55%]`}
          >
            {annMsgs.map((m) => {
              const cleaned = String(m.content || "")
                .replace(/^📢\s*/, "")
                .replace(/giveaway/gi, "Appreciation");
              const text = `@${m.username}: ${cleaned}`;
              // Auto-tune speed: longer text = a bit longer duration (medium-slow, readable)
              const duration = Math.min(60, Math.max(16, Math.round(text.length * 0.28)));
              return (
                <div
                  key={m.id}
                  className="pointer-events-auto relative flex items-center gap-2 overflow-hidden rounded-full border border-accent/50 bg-gradient-to-r from-accent/60 via-primary/55 to-accent/60 py-1 pl-2 pr-8 text-[11px] font-semibold text-white shadow-[0_4px_24px_-6px_hsl(var(--primary)/0.55)] backdrop-blur-md"
                >
                  <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[9px] uppercase tracking-wider text-accent-foreground">
                    Announcement
                  </span>
                  <div className="ann-marquee-viewport ann-fade-mask relative flex-1 overflow-hidden">
                    <div
                      className="ann-marquee-track py-1"
                      style={{ ["--ann-duration" as any]: `${duration}s` }}
                    >
                      <span className="px-6">{text}</span>
                    </div>
                  </div>
                  <button
                    onClick={() => setDismissedAnnouncementIds((s) => new Set(s).add(m.id))}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-0.5 text-white/90 hover:bg-black"
                    title="Dismiss"
                    aria-label="Dismiss announcement"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Pinned auction card removed per request */}

      {/* 🆕 Live Seller Dashboard — docked to the right edge, independent from auction card. */}
      {!ended && isSeller && !(stream.mode === "show_off" && flexImmersive) && (
        <div ref={dashboardRef} data-testid="live-dashboard" className="pointer-events-none absolute z-[41] flex justify-end" style={sideOn ? { top: 56, right: 8, width: sideW - 16, maxHeight: audienceHeightLimit(viewportH, showChat) } : { top: 56, right: 0, maxHeight: Math.max(64, Math.min(viewportH - bottomPanelHeight - (chatStripH || (!boxed && showChat ? 128 : 0)) - 64, audienceHeightLimit(viewportH, showChat), showChat ? Math.floor((chatStripH || viewportH * 0.24) * 0.8) : viewportH)) }}>
          <LiveSellerDashboard
            fill={sideOn}
            compact={showChat || stacked || viewportH < 600}
            activityNotices={activityNotices}
            viewers={liveViewers}
            startHidden={stacked}
            streamId={stream.id}
            hostId={stream.seller_id}
            startedAt={stream.started_at || null}
            viewerCount={viewerCount || 0}
            scheduledShowId={(stream as any).scheduled_show_id || null}
            isFlex={stream.mode === "show_off"}
            currentUserId={user?.id ?? null}
            currentUsername={sellerUsername || profile?.username || "host"}
          />
        </div>
      )}

      {/* Phones and upright tablets: the chat is its own strip between the video and the auction controls, with its
          message box attached. Changing its size resizes the video; it never covers the picture or the controls. */}
      {boxed && stacked && showChat && (
        <section aria-label="Live chat" data-live-section="chat" data-chat-mode={chatMode} className="absolute inset-x-0 z-10 flex flex-col border-t border-white/10 bg-black" style={{ bottom: bottomPanelHeight, height: chatStripH }}>
          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1 px-2 py-0.5">
            {isStaff ? (
              <div role="tablist" aria-label="Chat" className="flex min-w-0 gap-1 text-[11px] font-bold">
                <button type="button" role="tab" aria-selected={activeChatTab === "public"} onClick={() => switchChatTab("public")} className={`flex min-h-8 items-center gap-1 truncate rounded-full px-2.5 ${activeChatTab === "public" ? "bg-white/15 text-white" : "text-white/60"}`}>Public{publicUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="public-unread">{publicUnread > 99 ? "99+" : publicUnread}</span>}</button>
                <button type="button" role="tab" aria-selected={activeChatTab === "team"} onClick={() => switchChatTab("team")} className={`flex min-h-8 items-center gap-1 truncate rounded-full px-2.5 ${activeChatTab === "team" ? "bg-fuchsia-500/30 text-white" : "text-white/60"}`}><Lock className="h-3 w-3" /> Private Team{teamUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="team-unread">{teamUnread > 99 ? "99+" : teamUnread}</span>}</button>
              </div>
            ) : <p className="truncate px-1 text-[11px] font-bold uppercase tracking-wide text-white/70">Public Chat</p>}
            <span className="flex shrink-0 items-center gap-0.5">
              <button type="button" onClick={toggleHideActivity} aria-pressed={!hideActivity} data-testid="activity-toggle" title={hideActivity ? "Show who joins and leaves" : "Hide who joins and leaves"} aria-label={hideActivity ? "Show join and leave notices" : "Hide join and leave notices"} className={`flex min-h-8 min-w-8 items-center justify-center rounded-full ${hideActivity ? "text-white/35" : "text-white/80"}`}><Users2 className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => chooseChatMode(chatBig ? "compact" : "expanded")} aria-pressed={chatBig} data-testid="chat-size" className="flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] font-bold text-white/80 hover:text-white">
                {chatBig ? "Smaller" : "Bigger"}
              </button>
              <button type="button" onClick={() => chooseChatMode("hidden")} className="flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] font-bold text-white/70 hover:text-white" aria-label="Hide chat">
                <IconCollapse className="h-3.5 w-3.5" /> Hide
              </button>
            </span>
          </div>
          <div className="relative min-h-0 flex-1">
            <div ref={activeChatTab === "public" ? chatScrollRef : teamScrollRef} onScroll={onChatScroll} className="chat-scroll absolute inset-0 overflow-y-auto overscroll-contain px-2 pb-1">
              <div className="flex flex-col items-start gap-1">
                {activeChatTab === "public" && <LivePinnedComment extras={chatExtras} isStaff={isStaff} />}
                {(activeChatTab === "public" ? publicChatRows : teamChatMessages).length === 0 && <p className="w-full py-2 text-center text-xs text-white/50">No messages yet. Say hello.</p>}
                {(activeChatTab === "public" ? publicChatRows : teamChatMessages).slice(-60).map(renderChatRow)}
              </div>
            </div>
            {chatNewBelow > 0 && <button type="button" onClick={jumpChatToLatest} className="absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow">{chatNewBelow} new message{chatNewBelow === 1 ? "" : "s"} ↓</button>}
          </div>
          <div className="shrink-0 border-t border-white/10 px-2 py-1" data-live-section="chat-composer">
            {isStaff && activeChatTab === "team" && <p className="pb-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-300">Private Team Chat — buyers never see this</p>}
            {renderComposer()}
          </div>
        </section>
      )}

      {/* Full-screen video, buyers: optional chat over the picture. Each message fades after a few seconds and
          stays in the chat history; nothing here can be tapped, so it never blocks the bid controls. */}
      {buyerSections && viewerFull && showChat && (
        <div className="pointer-events-none absolute left-2 z-10 flex max-w-[70%] flex-col items-start gap-1 md:max-w-sm" style={{ bottom: bottomPanelHeight + 56 }}>
          {!stacked && <div className="rounded-xl bg-background/90"><LiveNoteBanner notes={liveNotes} isStaff={false} /></div>}
          {publicChatRows.filter((m) => now - new Date(m.created_at).getTime() < 7000).slice(-4).map((m: any) => m.is_activity ? (
            <p key={m.id} className="live-chat-fade max-w-full rounded-lg bg-black/55 px-2 py-1 text-[12px] italic text-white/70">{m.content}</p>
          ) : (
            <p key={m.id} className="live-chat-fade max-w-full truncate rounded-lg bg-black/55 px-2 py-1 text-[12px] text-white backdrop-blur">
              <span className="mr-1 font-semibold text-live-foreground">@{m.username}</span>{gifIdFromMessage(String(m.content)) ? "GIF" : String(m.content)}
            </p>
          ))}
        </div>
      )}

      {/* Phone, host and Flex rooms: chat above the controls, scrollable, never over the controls */}
      {!boxed && stacked && showChat && !(stream.mode === "show_off" && flexImmersive) && (
        <div data-live-section="chat-floating" className="pointer-events-none absolute left-2 right-16 z-10 flex min-h-0 flex-col items-stretch justify-end" style={{ bottom: bottomPanelHeight + 8, ...(isSeller ? { top: 64 + dashboardHeight } : {}) }}>
          <div
            ref={activeChatTab === "public" ? chatScrollRef : teamScrollRef}
            onScroll={onChatScroll}
            className={`chat-scroll pointer-events-auto min-h-0 w-full overflow-y-auto overscroll-contain rounded-xl ${isSeller ? (chatBig ? "max-h-full bg-black/55 p-1.5 backdrop-blur" : "max-h-full") : "max-h-[40dvh]"}`}
            style={isSeller ? { maxHeight: chatBig ? "100%" : "min(100%, 24dvh)" } : undefined}
          >
            <div className="flex flex-col items-start gap-1.5 pr-1">
              {activeChatTab === "public" && <LivePinnedComment extras={chatExtras} isStaff={isStaff} />}
              {(activeChatTab === "public" ? publicChatRows : teamChatMessages).slice(-30).map(renderChatRow)}
            </div>
          </div>
          <div className="pointer-events-auto mt-1 flex items-center gap-1.5">
            {chatNewBelow > 0 && <button type="button" onClick={jumpChatToLatest} className="rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow">{chatNewBelow} new message{chatNewBelow === 1 ? "" : "s"} ↓</button>}
            {isSeller && <button type="button" onClick={() => chooseChatMode(chatBig ? "compact" : "expanded")} aria-pressed={chatBig} data-testid="host-chat-size" className="min-h-8 rounded-full bg-black/60 px-3 text-[11px] font-bold text-white/90 backdrop-blur">{chatBig ? "Smaller chat" : "Bigger chat"}</button>}
          </div>
        </div>
      )}

      {/* Computer: dedicated chat panel in the lower-right corner, beside the auction controls */}
      {sideOn && showChat && (
        <section
          aria-label="Live chat"
          data-live-section="chat-dock"
          data-chat-mode={chatMode}
          className="absolute z-30 flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-black/80 shadow-2xl backdrop-blur-xl"
          style={{ right: 8, bottom: 8, width: sideW - 16, top: isSeller ? 64 + dashboardHeight : 64 }}
        >
          {device !== "phone-landscape" && <div role="separator" aria-orientation="vertical" aria-label="Drag to resize the chat" title="Drag to resize the chat" onPointerDown={dragChatWidth} className="absolute inset-y-0 left-0 z-20 w-2 cursor-col-resize touch-none hover:bg-white/20" />}
          <div className="flex shrink-0 items-center justify-between gap-1 border-b border-white/10 px-2 py-0.5 text-[11px] font-bold text-white/70">
            <button type="button" onClick={toggleHideActivity} aria-pressed={!hideActivity} data-testid="activity-toggle" className="flex min-h-7 items-center gap-1 rounded-full px-1.5 hover:text-white"><Users2 className="h-3.5 w-3.5" /> {hideActivity ? "Joins hidden" : "Joins shown"}</button>
            <span className="flex items-center gap-0.5">
              <button type="button" onClick={() => chooseChatMode(chatBig ? "compact" : "expanded")} aria-pressed={!chatBig} data-testid="chat-size" className="min-h-7 rounded-full px-1.5 hover:text-white">{chatBig ? "Compact" : "Wider"}</button>
              <button type="button" onClick={() => chooseChatMode("hidden")} className="min-h-7 rounded-full px-1.5 hover:text-white">Hide</button>
            </span>
          </div>
          <div role="tablist" aria-label="Chat" className="flex shrink-0 items-stretch border-b border-white/10 text-xs font-bold">
            <button type="button" role="tab" aria-selected={activeChatTab === "public"} onClick={() => switchChatTab("public")} className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-1.5 py-2.5 text-[11px] ${activeChatTab === "public" ? "bg-white/10 text-white" : "text-white/60 hover:text-white"}`}>
              <MessageCircle className="h-3.5 w-3.5" /> Public Chat
              {publicUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="public-unread">{publicUnread > 99 ? "99+" : publicUnread}</span>}
            </button>
            {isStaff && (
              <button type="button" role="tab" aria-selected={activeChatTab === "team"} onClick={() => switchChatTab("team")} className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-1.5 py-2.5 text-[11px] ${activeChatTab === "team" ? "bg-fuchsia-500/25 text-white" : "text-white/60 hover:text-white"}`}>
                <Lock className="h-3.5 w-3.5" /> Private Team Chat
                {teamUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="team-unread">{teamUnread > 99 ? "99+" : teamUnread}</span>}
              </button>
            )}
          </div>
          {activeChatTab === "public" && <LiveNoteBanner notes={liveNotes} isStaff={isStaff} />}
          <div className="relative min-h-0 flex-1">
            <div ref={chatDockPublicRef} onScroll={onChatScroll} role="tabpanel" aria-label="Public Chat" className={`chat-scroll absolute inset-0 overflow-y-auto overscroll-contain p-2 ${activeChatTab === "public" ? "" : "invisible"}`}>
              <div className="flex flex-col items-start gap-1.5">
                <LivePinnedComment extras={chatExtras} isStaff={isStaff} />
                {publicChatRows.length === 0 && <p className="w-full py-6 text-center text-xs text-white/50">No messages yet. Say hello.</p>}
                {publicChatRows.map(renderChatRow)}
              </div>
            </div>
            {isStaff && (
              <div ref={chatDockTeamRef} onScroll={onChatScroll} role="tabpanel" aria-label="Private Team Chat" className={`chat-scroll absolute inset-0 overflow-y-auto overscroll-contain p-2 ${activeChatTab === "team" ? "" : "invisible"}`}>
                <div className="flex flex-col items-start gap-1.5">
                  {teamChatMessages.length === 0 && <p className="w-full py-6 text-center text-xs text-white/50">Only the host and this show’s moderators can read and write here.</p>}
                  {teamChatMessages.map(renderChatRow)}
                </div>
              </div>
            )}
            {chatNewBelow > 0 && <button type="button" onClick={jumpChatToLatest} className="absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow-lg">{chatNewBelow} new message{chatNewBelow === 1 ? "" : "s"} ↓</button>}
          </div>
          <div className="shrink-0 space-y-1.5 border-t border-white/10 p-2">
            <p className={`text-[10px] font-bold uppercase tracking-wide ${activeChatTab === "team" && isStaff ? "text-fuchsia-300" : "text-white/60"}`}>
              {activeChatTab === "team" && isStaff ? "Posting to Private Team Chat — buyers never see this" : "Posting to Public Chat — everyone in the show sees this"}
            </p>
            {renderComposer()}
          </div>
        </section>
      )}

      {/* Bottom panel */}
      <div
        ref={bottomPanelRef}
        data-live-section="auction"
        className={`absolute bottom-0 left-0 right-0 z-20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${boxed ? "space-y-2 border-t border-white/10 bg-black pt-2.5" : "space-y-2.5 bg-gradient-to-t from-black via-black/85 to-transparent pt-8"}`}
        style={{ right: sideW }}
      >
        {stream.mode === "show_off" && (
          <>
            {/* Host: one compact toolbar. Its panels open in this area, and End Flex sits apart from the tools. */}
            {isSeller && !ended && (
              <FlexHostToolbar
                soundRequest={flexSoundRequest}
                micMuted={hostMicMuted}
                micAvailable={hostStudioCameras.length > 0}
                onToggleMic={toggleHostMic}
                camerasOpen={showHostCameraEditor && !hostCameraPanelCollapsed}
                onCameras={() => {
                  // Match Auction Live's camera opener, but never provision over another device's broadcast.
                  if (companionState !== "host") { if (companionMode) setCompanionCamerasOpen(true); return; }
                  if (flexNeedsCameraSetup) { if (!switchingToBrowserCam) void enableFlexCameraStudio(); return; }
                  openHostCameraControls();
                }}
                onGuests={() => setShowCollabPanel(true)}
                onVault={() => setFlexVaultOpen(true)}
                onSettings={() => setShowSettings((v) => !v)}
                immersive={flexImmersive}
                onImmersive={() => setFlexImmersive((v) => !v)}
                onEnd={endLive}
                ending={endingSession}
              />
            )}
            {(!isSeller || ended) && (
              <div className="flex justify-center">
                <button
                  onClick={() => setFlexImmersive((v) => !v)}
                  className="flex min-h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white/80 ring-1 ring-white/15 backdrop-blur active:scale-[0.98]"
                  title={flexImmersive ? "Show panels" : "Hide everything for full screen"}
                >
                  {flexImmersive ? "▣ Show panels" : "⛶ Full screen"}
                </button>
              </div>
            )}
            {!flexImmersive && (
              <>
                <FlexLiveControls
                  filtersOpen={flexFiltersOpen}
                  onFiltersOpenChange={setFlexFiltersOpen}
                  streamId={id}
                  isHost={isSeller}
                  userId={user?.id || null}
                  username={profile?.username || null}
                  currentFilter={stream.video_filter || "none"}
                  onShoutout={() => setShoutoutOpen(true)}
                  onBoost={() => setPromoteOpen(true)}
                />
                {isSeller && flexNeedsCameraSetup && (
                  <button
                    onClick={enableFlexCameraStudio}
                    disabled={switchingToBrowserCam}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary py-2.5 text-sm font-extrabold text-primary-foreground disabled:opacity-60 active:scale-[0.98]"
                  >
                    {switchingToBrowserCam ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    Set up Flex cameras
                  </button>
                )}
              </>
            )}
          </>
        )}
        {stream.mode !== "show_off" && (
          <>
            {!mobileHost && (<>
            {/* PRIORITY 1: Current Bid — centered, large, focal point. A seller on a phone or upright tablet gets it
                in one compact row, so the camera keeps the space. */}
            <div className={hostSections && stacked ? "flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center" : "flex flex-col items-center gap-0.5 text-center"}>
              <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-white/60">
                <span className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  Bid #{Number(stream.round_number || 0) + (auctionLive ? 1 : 0) || 1}
                </span>
                {ended || auctionFinished ? "Final Bid" : "Current Bid"}
                {!isSeller && (
                  <span data-auction-status className={`rounded px-1.5 py-0.5 text-[9px] font-bold normal-case tracking-normal ${auctionLive ? (remaining <= 10000 ? "bg-live text-live-foreground" : "bg-emerald-500/25 text-emerald-100") : "bg-white/10 text-white/70"}`}>
                    {auctionLive ? `⏱ ${Math.floor(remaining / 60000)}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")} left` : ended ? "Show ended" : auctionFinished ? "Round ended" : paused ? "Paused" : "Waiting for next item"}
                  </span>
                )}
              </p>
              <p
                key={`bid-${Number(stream.current_bid || 0)}`}
                className={`bid-bump font-extrabold text-primary tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] ${hostSections && stacked ? "text-2xl leading-none" : sectioned ? "text-3xl leading-none sm:text-4xl" : "text-4xl"}`}
              >
                {fmtMoney(Number(stream.current_bid || 0))}
              </p>
              {/* PRIORITY 3: Item / status (compact) */}
              <p className="line-clamp-1 max-w-full text-xs font-semibold text-white/90">
                {stream.current_item || (auctionLive ? "Live auction" : "Waiting for next item")}
                {!isSeller && (
                  <button type="button" onClick={() => setFeeDetailsOpen((v) => !v)} aria-expanded={feeDetailsOpen} className="ml-2 text-[10px] font-semibold text-white/60 underline underline-offset-2 hover:text-white">
                    {feeDetailsOpen ? "Hide details" : "Details"}
                  </button>
                )}
              </p>
              {/* Shipping + estimated buyer total — server-previewed so labels match the actual Stripe charge. */}
              {(() => {
                const bid = Number(stream.current_bid || 0);
                const ship = (bundleFee?.shippingCents ?? shownShipCents) / 100;
                const platformFee = (bundleFee?.platformFee ?? 0) / 100;
                const fallbackProcessing = bid + ship > 0
                  ? Math.ceil((((bid + ship) * 0.029 + 0.30) / (2 - 0.029)) * 100) / 100
                  : 0;
                const buyerProcessing = (bundleFee?.buyerProcessingFee ?? Math.round(fallbackProcessing * 100)) / 100;
                const estTax = (bundleFee?.taxCents ?? 0) / 100;
                const estTotal = liveEstimatedTotalCents({ bidCents: Math.round(bid * 100), shippingCents: Math.round(ship * 100), fallbackProcessingCents: Math.round(buyerProcessing * 100), preview: bundleFee }) / 100;
                const bundleActive = bundleFee?.feeSplitMode === "seller_absorbed" || !!bundleFee?.bundleDiscountActive;
                const showTax = !isSeller && !!bundleFee;
                const detailParts = [
                  `subtotal ${fmtMoney(bid)}`,
                  `shipping ${fmtMoney(ship)}`,
                  ...(platformFee > 0 ? [`platform fee ${fmtMoney(platformFee)}`] : []),
                  `processing ${fmtMoney(buyerProcessing)}`,
                  ...(showTax ? [bundleFee?.taxPending ? "sales tax shown at payment" : `tax ${fmtMoney(estTax)}`] : []),
                ];
                // Buyers: three plain figures in one row; the explanations open on request, so the bid button stays in reach.
                if (!isSeller) return (
                  <div className="mt-1 w-full max-w-md">
                    <dl className="grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded-lg bg-white/10 px-1 py-1">
                        <dt className="text-[9px] font-bold uppercase tracking-wide text-white/55">Shipping</dt>
                        <dd className="text-xs font-bold tabular-nums text-white">{ship > 0 ? fmtMoney(ship) : "Set by host"}</dd>
                      </div>
                      <div className="rounded-lg bg-white/10 px-1 py-1">
                        <dt className="text-[9px] font-bold uppercase tracking-wide text-white/55">Card processing (est.)</dt>
                        <dd className="text-xs font-bold tabular-nums text-white">{bundleActive ? fmtMoney(0) : bid > 0 ? `up to ${fmtMoney(buyerProcessing)}` : "—"}</dd>
                      </div>
                      <div className="rounded-lg bg-white/10 px-1 py-1">
                        <dt className="text-[9px] font-bold uppercase tracking-wide text-white/55">Est. total</dt>
                        <dd className="text-xs font-bold tabular-nums text-emerald-200">{bid > 0 ? fmtMoney(estTotal) : "—"}</dd>
                      </div>
                    </dl>
                    {feeDetailsOpen && (
                      <div className="mt-1 space-y-0.5 rounded-lg bg-white/5 p-2 text-left text-[10px] leading-snug text-white/75">
                        {bid > 0 && <p>Estimated total: {detailParts.join(" + ")}.</p>}
                        <p>{bundleActive
                          ? "No card processing for you on this payment — the seller covers it."
                          : `Card processing is up to ${fmtMoney(buyerProcessing)} with a US credit card and none with other cards. It is worked out the same way on every win in this show, and the exact amount is shown before you pay.`}</p>
                        {stream.item_description && <p>About this item: {stream.item_description}</p>}
                        {stream.shipping_method && <p>Shipping method: {stream.shipping_method}.</p>}
                        {showTax && <p>{bundleFee?.taxPending ? "Sales tax is shown at payment." : `Estimated sales tax: ${fmtMoney(estTax)}.`}</p>}
                      </div>
                    )}
                  </div>
                );
                return (
                  <div className={`flex flex-col items-center gap-1 ${hostSections && stacked ? "" : "mt-1"}`}>
                    <p className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-bold text-white/95 ring-1 ring-white/15 backdrop-blur">
                      📦 Shipping:&nbsp;
                      {ship > 0 ? (
                        <span className="text-emerald-300">{fmtMoney(ship)}</span>
                      ) : (
                        <span className="text-amber-300">set by host</span>
                      )}
                      {stream.shipping_method && (
                        <span className="text-white/60">· {stream.shipping_method}</span>
                      )}
                    </p>
                    {bundleFee && !isSeller && (
                      <p className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 backdrop-blur ${
                        bundleActive
                          ? "bg-emerald-500/25 text-emerald-100 ring-emerald-300/40"
                          : "bg-black/45 text-white/90 ring-white/15"
                      }`}>
                        {bundleActive
                          ? "No card processing for you on this payment — the seller covers it"
                          : `Card processing up to ${fmtMoney(buyerProcessing)} with a US credit card · none with other cards`}
                      </p>
                    )}
                    {auctionLive && bid > 0 && (
                      <p className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-primary/30 to-fuchsia-500/25 px-2.5 py-1 text-[10px] font-bold text-white/95 ring-1 ring-white/20 backdrop-blur">
                        <span className="text-white/70">Est. total</span>
                        <span className="tabular-nums text-emerald-200">{fmtMoney(estTotal)}</span>
                        <span className="text-white/55">
                          ({detailParts.join(" + ")})
                        </span>
                      </p>
                    )}
                    {auctionLive && bid > 0 && !isSeller && (
                      <p className="text-[9px] font-medium text-white/55">
                        {bundleActive
                          ? "No card processing for you on this payment — the seller covers it."
                          : "Card processing is worked out the same way on every win in this show. The exact amount is shown before you pay."}
                      </p>
                    )}
                  </div>
                );
              })()}


            </div>

            </>)}
            {/* 🆕 SNIPE buy-now strip (visible to non-sellers when host set a snipe price) */}
            {!isSeller && auctionLive && stream.snipe_price && !meBlockedOrBanned && (
              <button
                onClick={buyNowSnipe}
                data-tour="bin-button"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-yellow-400 py-2.5 text-sm font-extrabold text-black shadow-lg ring-2 ring-yellow-200 active:scale-[0.98]"
              >
                <Zap className="h-4 w-4" /> SNIPE Buy-Now {fmtMoney(Number(stream.snipe_price))}
              </button>
            )}

            {/* 🆕 Mystery break stays collapsed for viewers unless they tap it or host pins it */}
            {!isSeller &&
              stream.break_mode === "open" &&
              stream.break_slot_count &&
              !stream.break_force_visible && (
                <div className="flex justify-center">
                  <button
                    onClick={() => setShowViewerBreak(true)}
                    className="flex items-center gap-2 rounded-full bg-card/70 px-3 py-1.5 text-[11px] font-extrabold text-foreground shadow-lg ring-1 ring-white/15 backdrop-blur active:scale-[0.98]"
                  >
                    <Dice5 className="h-3.5 w-3.5 text-primary" />
                    🎴 View Break
                    <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {breakSlots.length}/{stream.break_slot_count}
                    </span>
                  </button>
                </div>
              )}

            {/* Mystery break results — shown after host closes claims */}
            {!isSeller && stream.break_mode === "closed" && breakSlots.length > 0 && (
              <div className="rounded-xl bg-card/40 p-3 text-xs">
                <p className="mb-1 font-bold text-white">🎲 Mystery Break results</p>
                <div className="grid grid-cols-2 gap-1">
                  {[...breakSlots]
                    .sort((a, b) => (a.slot_number || 0) - (b.slot_number || 0))
                    .map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded bg-white/5 px-2 py-1"
                      >
                        <span className="font-bold text-pink-300">
                          {stream.break_slot_prefix || "#"}
                          {s.slot_number}
                        </span>
                        <span className="truncate text-white/80">@{s.buyer_username}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* 🆕 Spin Wheel — viewers only see it when host enables viewer spins or a spin is live */}
            {!isSeller && wheel && wheelSlots.length > 0 && (
              <button
                onClick={() => setShowWheelOverlay(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-purple-500 py-2.5 text-sm font-extrabold text-white shadow-lg active:scale-[0.98]"
              >
                <RotateCw className={`h-4 w-4 ${wheel.is_spinning ? "animate-spin" : ""}`} />
                {wheel.is_spinning ? "Spinning live…" : "Spin the Wheel"}
                <span className="ml-1 text-[10px] font-semibold opacity-80">
                  {wheelSlots.filter((s) => s.is_active).length} prizes
                </span>
              </button>
            )}

            {/* Viewer Giveaway entry — chip with 1-tap join (auto-follows host if eligibility=followers) */}
            {!isSeller && (
              <ViewerGiveawayJoin
                streamId={id}
                sellerId={stream?.seller_id || null}
                userId={user?.id || null}
                username={profile?.username || null}
                isFollower={isFollowingHost}
                isBuyer={isPastBuyer}
                onFollowed={() => setIsFollowingHost(true)}
              />
            )}

            {!isSeller && (
              <>
                {auctionLive && !meBlockedOrBanned && !bidDisabled && (
                  <div data-tour="bid-controls" className="grid grid-cols-4 gap-2">
                    {[1, 5, 10, 25].map((inc) => (
                      <button
                        key={inc}
                        onClick={() => placeBidAmount(Number(stream.current_bid || 0) + inc)}
                        aria-label={`Bid plus ${inc} dollars`}
                        className="flex min-h-11 flex-col items-center justify-center rounded-xl bg-white/15 px-2 py-1.5 text-base font-extrabold tabular-nums leading-none text-white shadow-md ring-1 ring-white/20 backdrop-blur transition active:scale-90 active:bg-primary/40 hover:bg-white/25"
                      >
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white/60">Bid</span>
                        <span className="text-lg">+${inc}</span>
                      </button>
                    ))}
                  </div>
                )}
                {auctionLive && !meBlockedOrBanned && !bidDisabled && (
                  <FinalSaleNotice variant="compact" context="bid" />
                )}
                <div className="flex gap-2" data-live-section="bid-and-engagement">
                  <div className="relative flex-1">
                    {!buyerSections && !bidDisabled && !meBlockedOrBanned && holdAdd === 0 && (
                      <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 swipe-up-hint">
                        <div className="flex flex-col items-center text-[9px] font-bold uppercase tracking-wider text-primary-glow">
                          <span>Swipe ↑ +$3</span>
                        </div>
                      </div>
                    )}
                    <button
                      onPointerDown={bidDisabled || meBlockedOrBanned ? undefined : startHold}
                      disabled={bidDisabled || meBlockedOrBanned}
                      data-tour="hold-bid"
                      className="relative w-full select-none overflow-hidden rounded-xl bg-gradient-to-br from-red-600 via-red-500 to-red-700 py-3.5 text-base font-bold text-white shadow-[0_8px_24px_-8px_rgba(220,38,38,0.6)] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-muted disabled:bg-none disabled:text-muted-foreground disabled:shadow-none"
                    >
                      {!bidDisabled && !meBlockedOrBanned && holdAdd === 0 && (
                        <span className="pointer-events-none absolute inset-0 brand-shimmer opacity-50" />
                      )}
                      <span className="relative">
                        {meBlockedOrBanned
                          ? "🚫 You're muted/banned"
                          : bidDisabled
                            ? auctionFinished || ended
                              ? "Auction Ended"
                              : "Auction not started"
                            : holdAdd > 0
                              ? `+$${holdAdd} — release to bid`
                              : "THIS IS MINE  ↑ hold to bid"}
                      </span>
                    </button>
                  </div>
                  {!ended && !isSeller && (
                    <button
                      onClick={() =>
                        user ? setTipOpen(true) : toast.error("Sign in to shout out")
                      }
                      title="Send a shout-out tip"
                      className="flex min-h-11 min-w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 to-rose-600 px-3 py-2 text-[10px] font-bold text-white active:scale-[0.98]"
                    >
                      <Megaphone className="h-4 w-4" />
                      Shout
                    </button>
                  )}
                  {!ended && !isSeller && (stream as any)?.promotions_enabled !== false && (
                    <button
                      onClick={() =>
                        user ? setPromoteOpen(true) : toast.error("Sign in to promote")
                      }
                      title="Promote this live — boosts ranking on Discover"
                      className="flex min-h-11 min-w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-red-600 px-3 py-2 text-[10px] font-bold text-white active:scale-[0.98]"
                    >
                      <Flame className="h-4 w-4" />
                      Promote
                    </button>
                  )}
                </div>
              </>
            )}
            {isSeller && !ended && !paused && safety.inactiveWarning && (
              <HostInactivityCheckModal
                open
                autoEndAt={stream?.last_activity_at
                  ? new Date(stream.last_activity_at).getTime() + safety.tier.inactive_auto_end_minutes * 60_000
                  : null}
                onConfirm={safety.confirmActive}
              />
            )}
            {isSeller && !ended && !paused && (safety.inactiveWarning || safety.flexReminder) && (
              <div className="space-y-2 rounded-xl bg-amber-500/15 p-3 ring-1 ring-amber-400/40 backdrop-blur">
                <p className="text-center text-[11px] font-bold text-amber-100">
                  {safety.inactiveWarning
                    ? `Still live? No activity detected — stream auto-ends in ${Math.max(0, Math.ceil(((stream?.last_activity_at ? new Date(stream.last_activity_at).getTime() : Date.now()) + safety.tier.inactive_auto_end_minutes * 60_000 - Date.now()) / 60_000))}m unless you confirm.`
                    : "Flex Live session reminder"}
                </p>
                <div className="flex gap-1.5">
                  <button
                    onClick={safety.confirmActive}
                    disabled={safety.confirming}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary py-2 text-[11px] font-extrabold text-primary-foreground disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" /> I’m still live
                  </button>
                  {stream.stream_type === "show_off" && (
                    <button
                      onClick={async () => {
                        await safety.extendFlex();
                        toast.success("Flex Live extended");
                      }}
                      className="rounded-lg bg-fuchsia-500 px-3 py-2 text-[11px] font-extrabold text-white"
                    >
                      Extend
                    </button>
                  )}
                </div>
              </div>
            )}
            {isSeller && paused && (
              <div className="space-y-2 rounded-xl bg-amber-500/15 p-3 ring-1 ring-amber-400/40 backdrop-blur">
                <p className="text-center text-[11px] font-bold text-amber-200">
                  ⏸️ Paused{" "}
                  {pauseExpired
                    ? "— window expired"
                    : `· ${Math.floor(pauseMsLeft / 60000)}m ${Math.floor((pauseMsLeft % 60000) / 1000)}s left`}
                </p>
                {(stream as any).pause_message && (
                  <p className="rounded-md bg-black/30 p-2 text-center text-[11px] italic text-amber-100">
                    "{(stream as any).pause_message}"
                  </p>
                )}
                <div className="flex gap-1.5">
                  <button
                    onClick={resumeLive}
                    disabled={pauseExpired}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 py-2 text-[12px] font-extrabold text-white shadow active:scale-[0.98] disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" /> Resume
                  </button>
                  <button
                    onClick={confirmEndLive}
                    className="flex shrink-0 items-center justify-center gap-1 rounded-lg bg-live px-3 py-2 text-[11px] font-bold text-live-foreground active:scale-[0.98]"
                  >
                    <Square className="h-3 w-3" /> End for good
                  </button>
                </div>
              </div>
            )}
            {!isSeller && paused && !pauseExpired && (
              <div className="space-y-1.5 rounded-xl bg-amber-500/15 p-3 text-center ring-1 ring-amber-400/40 backdrop-blur">
                <p className="text-xs font-extrabold text-amber-100">⏸️ Host is on a quick break</p>
                <p className="text-[11px] tabular-nums text-amber-200">
                  Back within {Math.floor(pauseMsLeft / 3600000)}h{" "}
                  {Math.floor((pauseMsLeft % 3600000) / 60000)}m{" "}
                  {Math.floor((pauseMsLeft % 60000) / 1000)}s
                </p>
                {(stream as any).pause_message && (
                  <p className="rounded-md bg-black/30 p-2 text-[11px] italic text-amber-100">
                    "{(stream as any).pause_message}"
                  </p>
                )}
              </div>
            )}
            {mobileHost && !ended && !paused && (
              <MobileHostAuctionDock
                round={Number(stream.round_number || 0) + (auctionLive ? 1 : 0) || 1}
                price={fmtMoney(Number(stream.current_bid || 0))} active={auctionLive}
                item={auctionLive ? stream.current_item || "Live auction" : quickItem}
                shipping={`Shipping ${fmtMoney(shownShipCents / 100)} · ${stream.shipping_method || editShipMethod}`}
                remaining={auctionLive ? fmtRemaining(remaining) : `${editTimerSec}s`} startingPrice={editStartPrice} onStartingPrice={setEditStartPrice}
                onSetup={() => { if (auctionLive) setShowSettings(true); else setMobileItemSetup(true); }} onStart={() => { void quickStartAuction(); }}
                onFinish={() => { endedRef.current = true; void finalizeAuctionRound(); }}
                onExtra={() => setExtraOpen(true)}
              />
            )}
            {isSeller && !ended && !paused && (
              <HostSetupSurface mobile={mobileHost} open={mobileItemSetup} onOpenChange={setMobileItemSetup}>
              <div className="space-y-1.5">
                {/* Host focus toggle — collapses everything to maximize live video */}
                <button
                  onClick={() => setHostFocus((v) => !v)}
                  className={`${mobileHost ? "hidden" : "flex"} w-full items-center justify-center gap-1 rounded-lg bg-white/10 py-1 text-[10px] font-bold text-white/90 ring-1 ring-white/15 active:scale-[0.98]`}
                  title={hostFocus ? "Show all host panels" : "Hide panels for full video"}
                >
                  {hostFocus ? (
                    <ChevronLeft className="h-3 w-3 rotate-90" />
                  ) : (
                    <ChevronRight className="h-3 w-3 rotate-90" />
                  )}
                  {hostFocus ? "Show panels" : "Hide panels (focus video)"}
                </button>
                {(mobileHost || !hostFocus) && (
                  <>
                    {/* 🆕 Quick-Bar — start a round in one tap, no Settings round-trip */}
                    {!auctionLive && (
                      <div className="space-y-1.5 rounded-lg bg-card/70 p-2 ring-1 ring-white/10 backdrop-blur">
                        {/* Item row */}
                        <div className="flex items-center gap-1">
                          <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-wide text-white/70">
                            Item
                          </span>
                          <input
                            value={quickItem}
                            onChange={(e) => setQuickItem(e.target.value)}
                            placeholder="Optional — auto-names by bid price"
                            maxLength={60}
                            className="flex-1 rounded bg-background/80 px-2 py-1 text-[11px] font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-emerald-500/50"
                          />
                          <button
                            onClick={() => repeatLastQuick()}
                            disabled={!lastQuick}
                            title={lastQuick ? `Repeat: ${lastQuick.item}` : "No previous round"}
                            className="rounded bg-white/10 px-1.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
                          >
                            ↻
                          </button>
                          <button
                            onClick={() => { if (mobileHost) { setMobileItemSetup(false); setShowSettings(true); } else setShowSettings((v) => !v); }}
                            title="Advanced settings"
                            className="rounded bg-white/10 px-1.5 py-1 text-white"
                          >
                            <Settings className="h-3 w-3" />
                          </button>
                        </div>

                        {/* Price row — Bid Start | Buy Now */}
                        <div className="grid grid-cols-2 gap-1">
                          <label className="flex items-center gap-1 rounded bg-background/80 px-2 py-1">
                            <span className="text-[9px] font-extrabold uppercase tracking-wide text-white/70">
                              Bid Start
                            </span>
                            <span className="text-[11px] font-bold text-foreground">$</span>
                            <input
                              type="number"
                              min="1"
                              inputMode="decimal"
                              value={editStartPrice}
                              onChange={(e) => setEditStartPrice(e.target.value)}
                              className="w-full bg-transparent text-[11px] font-extrabold text-foreground outline-none"
                            />
                          </label>
                          <label className="flex items-center gap-1 rounded bg-background/80 px-2 py-1">
                            <span className="text-[9px] font-extrabold uppercase tracking-wide text-white/70">
                              Buy Now
                            </span>
                            <span className="text-[11px] font-bold text-foreground">$</span>
                            <input
                              type="number"
                              min="1"
                              inputMode="decimal"
                              value={quickBuyNow}
                              onChange={(e) => setQuickBuyNow(e.target.value)}
                              placeholder="—"
                              className="w-full bg-transparent text-[11px] font-extrabold text-foreground outline-none placeholder:text-muted-foreground"
                            />
                          </label>
                        </div>

                        {/* Timer pills */}
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="mr-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white/70">
                            Timer
                          </span>
                          {([5, 10, 15, 20, 30, 60] as const).map((s) => (
                            <button
                              key={s}
                              onClick={() => setEditTimerSec(String(s))}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${Number(editTimerSec) === s ? "bg-primary text-primary-foreground" : "bg-background/70 text-muted-foreground"}`}
                            >
                              {s}s
                            </button>
                          ))}
                        </div>

                        {/* Extras row */}
                        <div className="flex flex-wrap items-center gap-1 rounded bg-background/40 p-1">
                          <span className="text-[9px] font-extrabold uppercase tracking-wide text-white/70">
                            ​
                          </span>
                          <label className="flex cursor-pointer items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-bold text-white/90">
                            <input
                              type="checkbox"
                              checked={!!stream?.sudden_death_enabled}
                              onChange={async (e) => {
                                await supabase
                                  .from("live_streams")
                                  .update({ sudden_death_enabled: e.target.checked })
                                  .eq("id", id);
                              }}
                              className="h-3 w-3 accent-rose-500"
                            />
                            💀 SD
                          </label>
                          <label className="flex cursor-pointer items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-bold text-white/90">
                            <input
                              type="checkbox"
                              checked={editVoiceEnabled}
                              onChange={(e) => setEditVoiceEnabled(e.target.checked)}
                              className="h-3 w-3 accent-emerald-500"
                            />
                            🎙️ Voice
                          </label>
                          <label className="flex items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-bold text-white/90">
                            <span>📦 Shipping</span>
                            <select
                              value={editShipPreset}
                              onChange={async (e) => {
                                const key = e.target.value as ShippingPresetKey;
                                if ((key === "stamp" || key === "pwe") && !liveEnvelopeAllowed) return;
                                shipPresetManualRef.current = true;
                                setLiveShipTouched((n) => n + 1);
                                setEditShipPreset(key);
                                const p = SHIPPING_PRESETS[key];
                                const auto =
                                  p.flatRate && p.flatPriceUsd != null
                                    ? p.flatPriceUsd
                                    : Number(
                                        estimateShippingAndImportFees({
                                          subtotal: Number(editStartPrice) || 0,
                                          weightOz: p.weightOz,
                                          quantity: Number(editQuantity) || 1,
                                        }).shipping.toFixed(2),
                                      );
                                setEditShipMethod(p.label);
                                setEditShipPrice(String(auto));
                                // Push immediately so viewers see the new price/method
                                await supabase
                                  .from("live_streams")
                                  .update({ shipping_price: auto, shipping_method: p.label })
                                  .eq("id", id);
                              }}
                              className="rounded bg-background/80 px-1 py-0.5 text-[10px] font-bold text-white outline-none"
                            >
                              {(["stamp", "pwe", "bubble", "small_box"] as ShippingPresetKey[]).map(
                                (k) => {
                                  const short =
                                    k === "stamp"
                                      ? "Stamp"
                                      : k === "pwe"
                                        ? "PWE"
                                        : k === "bubble"
                                          ? "Bubble"
                                          : "Box";
                                  const price = presetEstimatedPriceUsd(k, {
                                    subtotal: Number(editStartPrice) || 0,
                                    quantity: Number(editQuantity) || 1,
                                  });
                                  return (
                                    <option key={k} value={k} disabled={(k === "stamp" || k === "pwe") && !liveEnvelopeAllowed} className="bg-card">
                                      {`${short} · ${presetCapacityLabel(k)} · $${price.toFixed(2)}`}
                                    </option>
                                  );
                                },
                              )}
                            </select>
                          </label>
                          {/* Slow-chat moved to Dashboard › Chat */}
                          <span className="ml-auto rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                            Ship ${sellerShipUsd.toFixed(2)}
                          </span>
                        </div>

                        <LivePackagePicker dark method={editShipMethod} onlyRawCards={liveOnlyRawCards} startValueCents={livePackageValueCents} onPick={applyLivePackage} />
                        {/* Voice trigger custom word — only when Voice is enabled */}
                        {editVoiceEnabled && (
                          <div className="flex items-center gap-1 rounded bg-emerald-500/10 p-1 ring-1 ring-emerald-400/30">
                            <span className="shrink-0 text-[9px] font-extrabold uppercase tracking-wide text-emerald-200">
                              🎙️ Trigger
                            </span>
                            <input
                              value={editVoicePhrase}
                              onChange={(e) => setEditVoicePhrase(e.target.value)}
                              placeholder="Type your magic word…"
                              maxLength={32}
                              className="flex-1 rounded bg-background/80 px-2 py-0.5 text-[11px] font-bold text-foreground outline-none placeholder:text-muted-foreground"
                            />
                          </div>
                        )}

                        {/* Action row — START + Extra + End */}
                        <div className={mobileHost ? "hidden" : "flex items-stretch gap-1"}>
                          <button
                            onClick={() => quickStartAuction()}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 py-2 text-xs font-extrabold text-white shadow active:scale-[0.98]"
                          >
                            <Play className="h-3.5 w-3.5" /> START
                          </button>
                          <button
                            type="button"
                            onClick={() => setExtraOpen(true)}
                            className="flex items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-500 px-3 py-2 text-xs font-bold text-white active:scale-[0.98]"
                          >
                            <Sparkles className="h-3.5 w-3.5" /> Extra
                          </button>
                          <button
                            onClick={endLive}
                            className="flex items-center justify-center gap-1 rounded-lg bg-live px-3 py-2 text-xs font-bold text-live-foreground active:scale-[0.98]"
                          >
                            <Square className="h-3.5 w-3.5" /> End
                          </button>
                        </div>
                      </div>
                    )}
                    {auctionLive && (
                      <div className={mobileHost ? "hidden" : "flex items-stretch gap-1"}>
                        <button
                          onClick={() => {
                            endedRef.current = true;
                            finalizeAuctionRound();
                          }}
                          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-orange-500 py-1 text-[10px] font-bold text-white shadow active:scale-[0.98]"
                        >
                          <Square className="h-2.5 w-2.5" /> End Auction
                        </button>
                        <button
                          type="button"
                          onClick={() => setExtraOpen(true)}
                          className="flex shrink-0 items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-500 px-2 py-1 text-[10px] font-bold text-white active:scale-[0.98]"
                        >
                          <Sparkles className="h-2.5 w-2.5" /> Extra
                        </button>
                        <button
                          onClick={endLive}
                          className="flex shrink-0 items-center justify-center gap-1 rounded-lg bg-live px-2 py-1 text-[10px] font-bold text-live-foreground active:scale-[0.98]"
                        >
                          <Square className="h-2.5 w-2.5" /> End Live
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              </HostSetupSurface>
            )}
            {ended && (
              <div className="rounded-xl bg-card/20 p-3 text-center text-xs backdrop-blur">
                {stream.winner_id
                  ? `Sold to @${stream.winner_username || "buyer"} for $${Number(stream.winning_bid || 0).toFixed(2)}`
                  : "Live ended"}
              </div>
            )}
          </>
        )}

        {/* Chat input — hidden in Flex immersive mode */}
        {!(stream.mode === "show_off" && flexImmersive) && (
          <>
            <div className={`space-y-1.5 ${stacked && !boxed ? "" : "hidden"}`}>
              {isStaff && (
                <div role="tablist" aria-label="Chat" className="flex gap-1 text-[11px] font-bold">
                  <button type="button" role="tab" aria-selected={activeChatTab === "public"} onClick={() => switchChatTab("public")} className={`flex items-center gap-1 rounded-full px-3 py-1 ${activeChatTab === "public" ? "bg-white text-black" : "bg-white/10 text-white"}`}>Public Chat{publicUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="public-unread">{publicUnread}</span>}</button>
                  <button type="button" role="tab" aria-selected={activeChatTab === "team"} onClick={() => switchChatTab("team")} className={`flex items-center gap-1 rounded-full px-3 py-1 ${activeChatTab === "team" ? "bg-fuchsia-500 text-white" : "bg-white/10 text-white"}`}><Lock className="h-3 w-3" /> Private Team Chat{teamUnread > 0 && <span className="rounded-full bg-live px-1.5 text-[10px] font-black text-live-foreground" data-testid="team-unread">{teamUnread}</span>}</button>
                </div>
              )}
              {isStaff && activeChatTab === "team" && <p className="text-[10px] font-bold uppercase tracking-wide text-fuchsia-300">Posting to Private Team Chat — buyers never see this</p>}
              {renderComposer()}
            </div>
          </>
        )}
      </div>

      {/* End Live confirmation — pause for 3h (with custom message) or end for good */}
      {endLiveOpen && isSeller && createPortal(
        <div
          role="dialog" aria-label="End live session" aria-modal="true"
          className="fixed inset-0 z-[200] flex items-end justify-center bg-background/80 p-3 sm:items-center"
          onClick={() => { if (!endingSession) setEndLiveOpen(false); }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl bg-card p-4 text-foreground shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold">
                {stream.mode === "show_off" ? "End Flex?" : "End live?"}
              </p>
              <button onClick={() => setEndLiveOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Quick break? Pause for up to <strong>3 hours</strong> — viewers see a "Be right back"
              countdown with your message. After 3h the stream auto-disappears.
            </p>
            {stream.mode !== 'show_off' && <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs"><p className="font-bold">Check unpaid wins before ending.</p><p className="mt-1">Unpaid wins expire when you officially end this show. Buyers must fix payment now, inside the live. Payments already processing are reconciled before items are released; paid orders move to fulfillment.</p></div>}
            <input
              value={pauseMessageDraft}
              onChange={(e) => setPauseMessageDraft(e.target.value.slice(0, 140))}
              placeholder='Optional message — e.g. "Bathroom break, back at 9pm"'
              className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
            />
            {endWait !== null && <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <p className="font-bold">A bidder holds this round.</p>
              <p className="mt-0.5 text-muted-foreground">Your video stays on and the show ends by itself in about {endWait} seconds, as soon as the timer finishes and the winner is recorded. No bid is lost.</p>
              <button type="button" onClick={cancelPendingEnd} className="mt-2 rounded-lg border border-border px-3 py-1.5 font-bold">Keep the show running</button>
            </div>}
            <div className="space-y-2">
              <button
                onClick={pauseLiveFor3h}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-2.5 text-sm font-extrabold text-white shadow active:scale-[0.98]"
              >
                ⏸️ Pause up to 3 hours
              </button>
              <Button
                onClick={confirmEndLive}
                disabled={endingSession}
                variant="destructive" className="w-full"
              >
                {endingSession ? <Loader2 className="animate-spin" /> : <Square />}
                {endingSession ? 'Ending…' : stream.mode === "show_off" ? "End Flex for good" : "End live for good"}
              </Button>
              <button
                onClick={() => setEndLiveOpen(false)}
                className="w-full rounded-xl bg-muted py-2 text-xs text-muted-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>, document.body
      )}
      {endedSummary && isSeller && createPortal(
        <div role="dialog" aria-label={stream.mode === 'show_off' ? "Flex summary" : "Show summary"} aria-modal="true" className="app-dialog-backdrop fixed inset-0 z-[200] flex items-end justify-center overflow-y-auto bg-background/90 p-3 sm:items-center">
          <div className="w-full max-w-lg space-y-3 rounded-2xl bg-card p-4 text-foreground shadow-2xl">
            {stream.mode === 'show_off' ? (
              <>
                <p className="text-sm font-bold">Your Flex has ended</p>
                <p className="text-xs text-muted-foreground">Viewers were told, your Flex left Live Now and your camera and microphone were released.</p>
                <FlexSummaryCard streamId={id} share />
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={() => nav({ to: '/flex-insights' })}>View Flex Insights</Button>
                  <Button variant="outline" onClick={() => nav({ to: '/feed' })}>Return to Community</Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-bold">Your show has ended</p>
                <p className="text-xs text-muted-foreground">Viewers were told, the show left Live Now and your camera and microphone were released. No sales were recorded in this show.</p>
                <ShowSummaryCard streamId={id} />
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={() => nav({ to: '/store' })}>Go to Seller Hub</Button>
                  <Button variant="outline" onClick={() => setEndedSummary(false)}>Stay here</Button>
                </div>
              </>
            )}
          </div>
        </div>, document.body
      )}

      {/* Snipe / Buy-Now price popup (seller) */}
      {snipeOpen && isSeller && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
          onClick={() => setSnipeOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl bg-card p-4 text-foreground shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <Zap className="h-4 w-4 text-yellow-500" /> Buy-Now Snipe
              </p>
              <button onClick={() => setSnipeOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Set a price viewers can hit to instantly win the current item.
            </p>
            <input
              type="number"
              min="1"
              inputMode="decimal"
              value={snipePriceInput}
              onChange={(e) => setSnipePriceInput(e.target.value)}
              placeholder={`Above current bid ($${Number(stream?.current_bid || 0).toFixed(0)})`}
              className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none"
              autoFocus
            />
            <div className="flex gap-2">
              {stream?.snipe_price && (
                <button
                  onClick={async () => {
                    await supabase.from("live_streams").update({ snipe_price: null }).eq("id", id);
                    setSnipeOpen(false);
                    toast.success("Snipe cleared");
                  }}
                  className="flex-1 rounded-lg bg-muted py-2 text-xs font-semibold"
                >
                  Clear
                </button>
              )}
              <button
                onClick={async () => {
                  await setSnipePriceNow();
                  setSnipeOpen(false);
                }}
                className="flex-1 rounded-lg bg-yellow-500 py-2 text-xs font-bold text-black"
              >
                Set Snipe
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share modal */}
      <ShareLiveModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        streamId={id}
        title={stream?.title || "Live auction"}
        thumbnailUrl={stream?.thumbnail_url}
        sellerUsername={sellerUsername}
        isLive={stream?.status === "live"}
      />

      {scanning && (
        <CardScanner
          liveMode={isSeller}
          onResult={onScanResult}
          onClose={() => setScanning(false)}
        />
      )}

      {/* Shout-Out modal */}
      {shoutoutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
          onClick={() => setShoutoutOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-card p-4 text-foreground shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <Megaphone className="h-4 w-4 text-primary" /> Send a Shout-Out
              </p>
              <button onClick={() => setShoutoutOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-2 text-[11px] text-muted-foreground">
              Tip the seller and tell them what to shout. Make it fun! 🎉
              <br />
              You've spent <span className="font-semibold text-foreground">${mySpent}</span> ·{" "}
              <span className="font-semibold text-foreground">${50 - mySpent}</span> left this
              stream.
            </p>
            <textarea
              value={shoutoutMsg}
              onChange={(e) => setShoutoutMsg(e.target.value)}
              maxLength={140}
              rows={2}
              placeholder='e.g. "Shout out to my friend Mike!" or "Say hi to Tokyo!"'
              className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
            />
            <p className="mb-2 text-right text-[10px] text-muted-foreground">
              {shoutoutMsg.length}/140
            </p>

            <p className="mb-1 text-xs font-semibold">
              Amount: <span className="text-primary">${shoutoutAmt}</span>
            </p>
            <input
              type="range"
              min={5}
              max={Math.max(5, Math.min(50, 50 - mySpent))}
              step={1}
              value={shoutoutAmt}
              onChange={(e) => setShoutoutAmt(Number(e.target.value))}
              className="w-full accent-primary"
            />
            <div className="mt-1 mb-3 flex justify-between text-[10px] text-muted-foreground">
              <span>$5</span>
              <span>$25</span>
              <span>$50</span>
            </div>
            <div className="mb-3 grid grid-cols-4 gap-1.5">
              {[5, 10, 25, 50].map((v) => {
                const disabled = v > 50 - mySpent;
                return (
                  <button
                    key={v}
                    disabled={disabled}
                    onClick={() => setShoutoutAmt(v)}
                    className={`rounded-lg py-1.5 text-xs font-bold ${shoutoutAmt === v ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"} disabled:opacity-30`}
                  >
                    ${v}
                  </button>
                );
              })}
            </div>
            <button
              onClick={sendShoutout}
              className="w-full rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground"
            >
              Send ${shoutoutAmt} Shout-Out (safe mode)
            </button>
            <p className="mt-2 text-center text-[10px] text-muted-foreground">
              No real charge yet — payments turn on later.
            </p>
          </div>
        </div>
      )}

      {/* AI Spotlight — movable, collapsible card showcase (host can move/close; viewers can zoom) */}
      {hypeCard && (
        <CardSpotlight
          card={hypeCard}
          isHost={isSeller}
          onClose={() => {
            setHypeCard(null);
            spotlightChanRef.current?.send({ type: "broadcast", event: "hide", payload: {} });
          }}
        />
      )}

      {/* Announcement entry and Chat tools use the same timed-note workflow. */}
      {annOpen && isStaff && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={() => setAnnOpen(false)}>
        <div role="dialog" aria-label="Post promo note" onClick={(e) => e.stopPropagation()} className="max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-card p-4 text-foreground">
          <div className="mb-2 flex items-center justify-between"><p className="font-bold">Promo / Note</p><button type="button" aria-label="Close promo note" onClick={() => setAnnOpen(false)} className="flex min-h-11 min-w-11 items-center justify-center"><X className="size-4" /></button></div>
          <LiveNoteComposer notes={liveNotes} onPosted={() => setAnnOpen(false)} />
        </div>
      </div>}

      {/* Collab panel — host invites/manages co-hosts; viewers can request to join */}
      {showCollabPanel && stream && (
        <CollabPanel
          streamId={id}
          hostId={stream.seller_id}
          hostUsername={sellerUsername || profile?.username || "host"}
          currentUserId={user?.id || null}
          isHost={isSeller}
          allowRequests={!!stream.allow_collab_requests}
          maxParticipants={stream.max_collab_count || 4}
          onClose={() => setShowCollabPanel(false)}
        />
      )}

      {/* Live viewer list modal — clickable count opens this; host can invite to collab */}
      {showViewerList && stream && (
        <ViewerListModal
          streamId={id}
          hostId={stream.seller_id}
          hostUsername={sellerUsername || profile?.username || "host"}
          currentUserId={user?.id || null}
          isHost={isSeller}
          modIds={new Set(mods.map((m: any) => m.mod_user_id))}
          onClose={() => setShowViewerList(false)}
        />
      )}

      {/* One card behind every username in the room: join and leave lines, chat senders and @mentions. */}
      <LiveUserCard
        target={chatActionMenu}
        onClose={() => setChatActionMenu(null)}
        viewer={user && profile?.username ? { id: user.id, username: profile.username } : null}
        streamId={id}
        hostId={stream.seller_id}
        isHost={!!isSeller}
        modIds={modUserIdSet}
        blockedIds={myBlockedIds}
        mod={isStaff ? {
          restriction: (userId) => liveRestriction(chatActions, userId, Date.now()),
          warn: async (target) => { setChatActionMenu(null); await sendMsg(moderatorWarningText(target.username), false, { audience: "public" }); toast.success(`Warning sent to @${target.username}`); },
          act: async (target, action) => { await chatAction(target, action, 5); },
        } : undefined}
      />

      {/* 🆕 Mystery Break panel — character editor + live claims + spin reveal */}
      {showBreakPanel && isSeller && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
          onClick={() => setShowBreakPanel(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-2xl bg-card text-foreground shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border/50 p-4 pb-3">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <Dice5 className="h-4 w-4 text-primary" /> Mystery Break
              </p>
              <button onClick={() => setShowBreakPanel(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4">
              <p className="mb-3 text-[11px] text-muted-foreground">
                Name each slot (Charizard, Team A, Box #3 — anything). Buyers tap to claim. When all
                are claimed, hit <b>Spin reveal</b> and a fun wheel pops out for everyone.
              </p>

              <div className="mb-3 grid grid-cols-2 gap-2">
                <label className="text-[11px] text-muted-foreground">
                  Slot count
                  <input
                    type="number"
                    min="2"
                    max="50"
                    value={breakSlotCount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBreakSlotCount(v);
                      const n = Math.max(2, Math.min(50, Number(v) || 0));
                      setBreakCharacters((arr) => {
                        if (n <= arr.length) return arr.slice(0, n);
                        return [
                          ...arr,
                          ...Array.from(
                            { length: n - arr.length },
                            (_, i) => `Character ${arr.length + i + 1}`,
                          ),
                        ];
                      });
                    }}
                    disabled={stream.break_mode === "open"}
                    className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm font-bold outline-none disabled:opacity-50"
                  />
                </label>
                <label className="text-[11px] text-muted-foreground">
                  Price/slot $
                  <input
                    type="number"
                    min="1"
                    value={breakPrice}
                    onChange={(e) => setBreakPrice(e.target.value)}
                    onBlur={() =>
                      supabase
                        .from("live_streams")
                        .update({ break_slot_price: Math.max(1, Number(breakPrice) || 10) })
                        .eq("id", id)
                    }
                    className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm font-bold outline-none"
                  />
                </label>
              </div>

              {/* Character roster — one input per slot */}
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  Slot names ({Math.max(2, Math.min(50, Number(breakSlotCount) || 0))})
                </p>
                <button
                  type="button"
                  disabled={stream.break_mode === "open" || (Number(breakSlotCount) || 0) >= 50}
                  onClick={() => {
                    const next = Math.min(50, (Number(breakSlotCount) || 0) + 1);
                    setBreakSlotCount(String(next));
                    setBreakCharacters((arr) => [...arr, `Character ${arr.length + 1}`]);
                  }}
                  className="flex items-center gap-1 rounded-md bg-primary/15 px-2 py-1 text-[10px] font-bold text-primary disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" /> Add slot
                </button>
              </div>
              <div className="mb-3 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border/50 bg-muted/20 p-2">
                {Array.from(
                  { length: Math.max(2, Math.min(50, Number(breakSlotCount) || 0)) },
                  (_, i) => {
                    const taken = breakSlots.find((s) => s.slot_number === i + 1);
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <span className="w-6 shrink-0 text-center text-[10px] font-bold text-muted-foreground">
                          {i + 1}
                        </span>
                        <input
                          value={breakCharacters[i] ?? ""}
                          onChange={(e) =>
                            setBreakCharacters((arr) => {
                              const next = [...arr];
                              next[i] = e.target.value;
                              return next;
                            })
                          }
                          onBlur={() => saveBreakCharacters(breakCharacters)}
                          placeholder={`Character ${i + 1}`}
                          className="flex-1 rounded-md bg-input px-2 py-1.5 text-xs outline-none"
                        />
                        {taken ? (
                          <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            @{taken.buyer_username}
                          </span>
                        ) : (
                          <span className="w-14 shrink-0 text-right text-[9px] text-muted-foreground">
                            open
                          </span>
                        )}
                      </div>
                    );
                  },
                )}
              </div>

              <label className="mb-3 block text-[11px] text-muted-foreground">
                Default prefix (used when a slot name is left blank)
                <input
                  value={breakPrefix}
                  onChange={(e) => setBreakPrefix(e.target.value.slice(0, 12))}
                  onBlur={() =>
                    supabase
                      .from("live_streams")
                      .update({ break_slot_prefix: breakPrefix.trim() || null })
                      .eq("id", id)
                  }
                  placeholder='e.g. "Box "'
                  className="mt-1 w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
                />
              </label>

              {stream.break_mode === "open" ? (
                <div className="space-y-2">
                  <div className="rounded-lg bg-muted/40 p-2 text-[11px]">
                    <p className="font-semibold">
                      Claimed: {breakSlots.length}/{stream.break_slot_count}
                    </p>
                  </div>
                  <Button
                    onClick={spinBreakWheel}
                    disabled={breakReveal.busy || (!!breakReveal.draw && !breakReveal.draw.settled_at)}
                    className="w-full gap-1.5"
                  >
                    <RotateCw className="h-4 w-4" />{" "}
                    {stream.break_wheel_spinning
                      ? "Spinning…"
                      : breakSlots.length === 0
                        ? "🎡 Test spin (no claims yet)"
                        : "🎡 Spin reveal wheel"}
                  </Button>
                  <button
                    onClick={closeBreakClaims}
                    disabled={drawAnim}
                    className="w-full rounded-lg bg-card-foreground/10 py-2 text-xs font-bold text-foreground disabled:opacity-50"
                  >
                    {drawAnim ? "Locking…" : "🔒 Close claims"}
                  </button>
                </div>
              ) : (
                <button
                  onClick={startBreakMode}
                  className="w-full rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground"
                >
                  <Users className="mr-1 inline h-3.5 w-3.5" /> Open break for claims
                </button>
              )}

              {/* 🆕 Host toggle: force break panel over viewer screens */}
              <label className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-muted/20 p-2.5 text-xs">
                <span className="flex flex-col">
                  <span className="font-bold">Pin break grid over viewer live screen</span>
                  <span className="text-[10px] text-muted-foreground">
                    Off = viewers see only "View Break" and can collapse it anytime
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={!!stream.break_force_visible}
                  onChange={async (e) => {
                    const checked = e.target.checked;
                    setStream((prev: any) =>
                      prev ? { ...prev, break_force_visible: checked } : prev,
                    );
                    await supabase
                      .from("live_streams")
                      .update({ break_force_visible: checked })
                      .eq("id", id);
                  }}
                  className="h-4 w-4"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 🆕 Viewer Mystery Break drawer — compact sheet by default; fullscreen only when host pins it */}
      {showViewerBreak &&
        !isSeller &&
        stream &&
        stream.break_mode === "open" &&
        stream.break_slot_count && (
          <div
            className={`fixed inset-x-0 bottom-0 z-50 flex justify-center ${stream.break_force_visible ? "top-0 items-center bg-black/55 p-3 backdrop-blur-sm" : "pointer-events-none p-2 pb-[5.25rem]"}`}
            onClick={() => !stream.break_force_visible && setShowViewerBreak(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`pointer-events-auto flex w-full max-w-sm flex-col animate-in slide-in-from-bottom rounded-2xl bg-card p-3 text-foreground shadow-2xl ring-1 ring-border/60 ${stream.break_force_visible ? "max-h-[85dvh]" : "max-h-[70dvh]"}`}
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  <Dice5 className="h-4 w-4 text-primary" /> Mystery Break
                  <span className="rounded-full bg-pink-500/20 px-2 py-0.5 text-[10px] font-bold text-pink-300">
                    {breakSlots.length}/{stream.break_slot_count}
                  </span>
                </p>
                {!stream.break_force_visible && (
                  <button
                    onClick={() => setShowViewerBreak(false)}
                    className="rounded-full p-1 hover:bg-muted"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mb-3 text-[11px] text-muted-foreground">
                {stream.break_force_visible
                  ? "Host pinned this break grid"
                  : "Tap a slot to claim · choices save instantly"}
              </p>
              <div
                className="grid min-h-0 flex-1 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain pr-1 [-webkit-overflow-scrolling:touch] [scroll-behavior:smooth] [touch-action:pan-y]"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {Array.from({ length: stream.break_slot_count }, (_, i) => i + 1).map((n) => {
                  const taken = breakSlots.find((s) => s.slot_number === n);
                  const mine = taken && taken.buyer_id === user?.id;
                  const selected = selectedBreakSlots.includes(n);
                  const charLabel =
                    (Array.isArray(stream.break_characters) && stream.break_characters[n - 1]) ||
                    `${stream.break_slot_prefix || "#"}${n}`;
                  return (
                    <button
                      key={n}
                      onClick={() => !taken && toggleBreakSlotSelection(n)}
                      disabled={!!taken}
                      className={`flex aspect-square min-h-0 flex-col items-center justify-center gap-0.5 rounded-md p-1.5 text-[10px] font-bold leading-tight ${
                        mine
                          ? "bg-emerald-500 text-white ring-2 ring-emerald-200"
                          : taken
                            ? "bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/40 cursor-not-allowed"
                            : selected
                              ? "bg-primary text-primary-foreground ring-2 ring-primary/40"
                              : "bg-gradient-to-br from-pink-500 to-purple-500 text-white active:scale-95"
                      }`}
                    >
                      <span className="text-sm font-extrabold leading-none">#{n}</span>
                      <span className="line-clamp-2 max-w-full px-0.5 text-[9px] leading-tight opacity-95">
                        {charLabel}
                      </span>
                      {taken ? (
                        <span className="line-clamp-1 max-w-full truncate rounded bg-black/30 px-1 text-[9px] font-extrabold">
                          {mine ? "✓ YOURS" : `@${taken.buyer_username}`}
                        </span>
                      ) : (
                        <span className="text-[8px] uppercase tracking-wide opacity-70">open</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                onClick={claimSelectedBreakSlots}
                disabled={selectedBreakSlots.length === 0 || claimingBreakSlots}
                className="mt-3 w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                {claimingBreakSlots
                  ? "Charging…"
                  : selectedBreakSlots.length > 0
                    ? `Claim mine · $${(Number((stream as any).break_slot_price || breakPrice) * selectedBreakSlots.length).toFixed(2)}${selectionCountdown ? ` · ${selectionCountdown}s` : ""}`
                    : "Choose characters"}
              </button>
              {!stream.break_force_visible && (
                <button
                  onClick={() => setShowViewerBreak(false)}
                  className="mt-2 w-full rounded-lg bg-muted py-2 text-xs font-bold text-foreground"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        )}

      {drawAnim && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur">
          <div className="animate-in zoom-in text-center">
            <Dice5 className="mx-auto h-16 w-16 animate-spin text-yellow-300" />
            <p className="mt-3 text-2xl font-extrabold tracking-wider text-white">
              SHUFFLING TEAMS…
            </p>
            <p className="mt-1 text-sm text-white/70">Random fair draw in progress</p>
          </div>
        </div>
      )}

      {/* 🆕 BREAK REVEAL WHEEL — fullscreen, fun, visible to ALL viewers */}
      {breakReveal.draw &&
        (() => {
          const draw = breakReveal.draw;
          if (!draw) return null;
          const claimed = draw.slots;
          const palette = [
            "#ec4899",
            "#7c3aed",
            "#f59e0b",
            "#10b981",
            "#3b82f6",
            "#ef4444",
            "#06b6d4",
            "#a855f7",
            "#14b8a6",
            "#f97316",
          ];
          const wheelSlots: WheelSlot[] = claimed.map((slot, i) => ({
            id: String(slot.slot_number),
            label: draw.preview ? slot.label : `${slot.label} · @${slot.username}`,
            weight: 1,
            color: palette[i % palette.length],
            is_active: true,
          }));
          if (wheelSlots.length === 0) return null;
          const targetId = String(draw.slot_number);
          const startedAt = Date.parse(draw.started_at);
          const finishAt = Date.parse(draw.ends_at);
          const landed = claimed.find((slot) => slot.slot_number === draw.slot_number);
          const winnerLabel = landed?.label;
          const winnerUser = landed?.username;
          const spinning = !draw.settled_at;
          return (
            <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-gradient-to-br from-purple-900/95 via-black/90 to-pink-900/95 p-4 backdrop-blur-sm animate-in fade-in">
              {isSeller && !spinning && (
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Close break reveal"
                  onClick={() => void breakReveal.close()}
                  className="absolute right-4 top-4"
                >
                  <X className="h-5 w-5" />
                </Button>
              )}
              <p className="mb-1 flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-amber-300">
                <Dice5 className="h-3.5 w-3.5" /> Mystery Break Reveal
              </p>
              <p className="mb-4 text-[11px] text-white/70">
                {claimed.length} contenders · the wheel decides
              </p>
              <SpinWheel
                slots={wheelSlots}
                spinning={spinning}
                targetSlotId={targetId}
                startedAt={startedAt}
                finishAt={finishAt}
                size={Math.min(
                  360,
                  typeof window !== "undefined"
                    ? Math.min(window.innerWidth, window.innerHeight) - 180
                    : 320,
                )}
              />
              {!spinning && draw.outcome === 'revealed' && winnerLabel && winnerUser && (
                <div className="mt-6 w-full max-w-sm rounded-2xl bg-gradient-to-r from-amber-400 via-pink-500 to-purple-500 p-4 text-center shadow-2xl ring-2 ring-white/30 animate-in zoom-in">
                  <Trophy className="mx-auto h-8 w-8 text-white" />
                  <p className="mt-1 text-lg font-extrabold tracking-tight text-white">
                    {winnerLabel}
                  </p>
                  <p className="text-sm font-bold text-white/90">{draw.preview ? 'Test spin — no paid claims' : `goes to @${winnerUser} 🎉`}</p>
                </div>
              )}
              {!spinning && draw.outcome === 'unavailable' && (
                <p className="mt-4 text-sm text-destructive">This paid slot is no longer eligible. No win was announced.</p>
              )}
              {spinning && (
                <p className="mt-4 animate-pulse text-sm font-bold text-amber-200">🎡 Spinning…</p>
              )}
            </div>
          );
        })()}

      {/* 🆕 Spin Wheel — fullscreen overlay (visible to ALL viewers when open) */}
      {showWheelOverlay && wheel && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <button
            onClick={() => setShowWheelOverlay(false)}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
            <RotateCw className="h-3.5 w-3.5" /> {wheel.title || "Spin to Win"}
          </p>
          <p className="mb-4 text-[11px] text-white/60">
            Spin time:{" "}
            {String(wheel.spin_speed).match(/^\d+$/) ? `${wheel.spin_speed}s` : wheel.spin_speed} ·{" "}
            {wheelSlots.filter((s) => s.is_active).length} prizes
          </p>
          <SpinWheel
            slots={wheelSlots}
            spinning={!!wheel.is_spinning}
            targetSlotId={wheel.spin_target_slot_id || null}
            startedAt={wheel.spin_started_at ? new Date(wheel.spin_started_at).getTime() : null}
            finishAt={wheel.spin_ends_at ? new Date(wheel.spin_ends_at).getTime() : null}
            size={Math.min(
              360,
              typeof window !== "undefined"
                ? Math.min(window.innerWidth, window.innerHeight) - 140
                : 320,
            )}
          />

          <div className="mt-6 flex w-full max-w-sm flex-col gap-2">
            {/* Host post-spin decision: Remove or Keep the landed slot */}
            {isSeller && wheel.pending_decision_slot_id && !wheel.is_spinning && (
              <div className="rounded-xl bg-white/10 p-3">
                <p className="mb-2 text-center text-xs text-white/80">
                  Landed on{" "}
                  <span className="font-bold text-amber-300">
                    {wheel.pending_decision_slot_label}
                  </span>{" "}
                  — keep it on the wheel or remove it?
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => decideAfterSpin("remove")}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-500 py-2.5 text-xs font-extrabold text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                  <button
                    onClick={() => decideAfterSpin("keep")}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2.5 text-xs font-extrabold text-white"
                  >
                    <Check className="h-3.5 w-3.5" /> Keep
                  </button>
                </div>
              </div>
            )}
            {!isSeller && wheel.pending_decision_slot_id && !wheel.is_spinning && (
              <div className="rounded-xl bg-white/5 p-3 text-center text-xs text-white/70">
                Waiting for host to decide on{" "}
                <span className="font-bold text-amber-300">
                  {wheel.pending_decision_slot_label}
                </span>
                …
              </div>
            )}

            {(isSeller || wheel.viewer_can_spin) &&
              !wheel.is_spinning &&
              !wheel.pending_decision_slot_id && (
                <button
                  onClick={triggerSpin}
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 py-3 text-base font-extrabold text-white shadow-lg active:scale-[0.98]"
                >
                  <RotateCw className="h-5 w-5" /> SPIN!
                </button>
              )}
            {wheel.is_spinning && (
              <div className="flex items-center justify-center gap-2 rounded-xl bg-white/10 py-3 text-sm font-bold text-white">
                <Lock className="h-4 w-4" /> Wheel locked while spinning
              </div>
            )}
            {!isSeller &&
              !wheel.viewer_can_spin &&
              !wheel.is_spinning &&
              !wheel.pending_decision_slot_id && (
                <p className="text-center text-xs text-white/50">
                  Only the host can spin right now
                </p>
              )}
            {isSeller &&
              wheel.is_locked &&
              !wheel.is_spinning &&
              !wheel.pending_decision_slot_id && (
                <button
                  onClick={resetWheel}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2 text-xs font-bold text-white/80"
                >
                  <Unlock className="h-3.5 w-3.5" /> Reset wheel (unlock editing)
                </button>
              )}
            {wheel.last_winner_slot_label &&
              !wheel.is_spinning &&
              !wheel.pending_decision_slot_id && (
                <div className="rounded-xl bg-white/5 p-3 text-center text-xs text-white/80">
                  Last spin:{" "}
                  <span className="font-bold text-amber-300">{wheel.last_winner_slot_label}</span> →{" "}
                  <span className="font-bold text-white">@{wheel.last_winner_username}</span>
                </div>
              )}
          </div>
        </div>
      )}

      {/* 🆕 Winner popup — appears for everyone when a spin lands */}
      {wheelWinnerPopup && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setWheelWinnerPopup(null)}
        >
          <div className="animate-in zoom-in-95 fade-in rounded-3xl bg-gradient-to-br from-amber-400 via-rose-500 to-purple-600 p-1 shadow-2xl">
            <div className="rounded-3xl bg-black/85 px-8 py-6 text-center">
              <Trophy className="mx-auto h-12 w-12 text-amber-300" />
              <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Wheel Result
              </p>
              <p className="mt-2 text-2xl font-extrabold text-white">{wheelWinnerPopup.slot}</p>
              <p className="mt-4 text-xs text-white/70">is now owned by</p>
              <p className="mt-1 text-xl font-extrabold text-amber-300">
                @{wheelWinnerPopup.winner} 🎉
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 🆕 Wheel editor — host only */}
      {showWheelEditor && isSeller && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
          onClick={() => setShowWheelEditor(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-card p-4 text-foreground shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <RotateCw className="h-4 w-4 text-primary" /> Spin Wheel
              </p>
              <button onClick={() => setShowWheelEditor(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 🆕 Host-only reminder: wheel wins still need to ship */}
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
              <span className="text-base leading-none">📦</span>
              <span>
                <span className="font-bold">Host only:</span> an item must ship out to the buyer
                when it is won on the wheel. The win auto-creates an order in your Seller Hub →
                Orders/Shipping.
              </span>
            </div>

            {wheel?.is_spinning && (
              <div className="mb-3 flex items-center gap-2 rounded-lg bg-yellow-500/20 p-2 text-[11px] text-yellow-300">
                <Lock className="h-3.5 w-3.5" /> Locked while spinning
              </div>
            )}
            {!wheel?.is_spinning && wheel?.is_locked && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-amber-500/15 p-2 text-[11px] text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" /> Wheel locked — reset to edit slots
                </span>
                <button
                  onClick={resetWheel}
                  className="flex items-center gap-1 rounded-md bg-amber-500/30 px-2 py-1 text-[10px] font-bold text-amber-100"
                >
                  <Unlock className="h-3 w-3" /> Reset
                </button>
              </div>
            )}

            {/* Settings */}
            <div className="mb-3 space-y-2 rounded-xl bg-muted/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-muted-foreground">Spin time</p>
                <div className="flex gap-1">
                  {(["5", "10", "15"] as const).map((s) => (
                    <button
                      key={s}
                      disabled={!!wheel?.is_spinning}
                      onClick={() => updateWheelSpeed(s)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${String(wheel?.spin_speed) === s ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"} disabled:opacity-50`}
                    >
                      {s}s
                    </button>
                  ))}
                </div>
              </div>
              <button
                disabled={!wheel}
                onClick={toggleViewerSpin}
                className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] font-bold ${wheel?.viewer_can_spin ? "bg-primary/20 text-primary" : "bg-background text-muted-foreground"}`}
              >
                <span>Allow viewers to spin</span>
                <span>{wheel?.viewer_can_spin ? "ON" : "OFF"}</span>
              </button>
              <p className="text-[10px] text-muted-foreground">
                After each spin you'll choose <b>Remove</b> or <b>Keep</b> the landed prize.
              </p>
            </div>

            {/* Add slot */}
            <div className="mb-3 flex gap-2">
              <input
                value={draftSlotLabel}
                onChange={(e) => setDraftSlotLabel(e.target.value)}
                placeholder="Prize / item"
                maxLength={40}
                disabled={!!wheel?.is_locked || !!wheel?.is_spinning}
                className="flex-1 rounded-lg bg-muted px-3 py-2 text-sm outline-none disabled:opacity-50"
              />
              <input
                value={draftSlotWeight}
                onChange={(e) => setDraftSlotWeight(e.target.value)}
                type="number"
                min="1"
                max="100"
                disabled={!!wheel?.is_locked || !!wheel?.is_spinning}
                className="w-16 rounded-lg bg-muted px-2 py-2 text-center text-sm outline-none disabled:opacity-50"
              />
              <button
                disabled={!!wheel?.is_spinning || !!wheel?.is_locked}
                onClick={addWheelSlot}
                className="flex items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[10px] text-muted-foreground">
                Higher weight = better odds. Min 2 slots to spin.
              </p>
              <button
                onClick={shuffleWheelSlots}
                disabled={
                  !!wheel?.is_spinning || !!wheel?.pending_decision_slot_id || wheelSlots.length < 2
                }
                className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[10px] font-bold text-foreground disabled:opacity-40"
              >
                <Shuffle className="h-3 w-3" /> Shuffle
              </button>
            </div>

            {/* Slot list */}
            <div className="mb-3 max-h-44 space-y-1 overflow-y-auto">
              {wheelSlots.length === 0 && (
                <p className="text-center text-xs text-muted-foreground">No slots yet</p>
              )}
              {wheelSlots.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-lg bg-muted/40 p-2">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                  <p className="min-w-0 flex-1 truncate text-xs font-semibold">{s.label}</p>
                  <span className="rounded bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                    ×{s.weight}
                  </span>
                  <button
                    disabled={!!wheel?.is_spinning || !!wheel?.is_locked}
                    onClick={() => removeWheelSlot(s.id)}
                    className="text-destructive disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setShowWheelEditor(false);
                  setShowWheelOverlay(true);
                }}
                disabled={!wheel || wheelSlots.filter((s) => s.is_active).length < 2}
                className="flex-1 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
              >
                Open & Spin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Host/Mod payment activity log — slide-in panel + floating toggle */}
      {isStaff && !hostFocus && stream.mode !== "show_off" && (
        <>
          {/* Payments pill is now inline in the header */}

{id && <LiveSmartCheckoutHost streamId={id} />}
                    <HostPaymentLog
            streamId={id}
            open={showPaymentLog}
            onClose={() => setShowPaymentLog(false)}
          />

          {/* Mods pill is now inline in the header; expanded panel below */}

          {/* Team messages are written in the Private Team Chat tab of the chat panel, never in a box over the controls. */}
        </>
      )}

      {/* Giveaway controls are host-only; viewers should never see an appreciation/gift button over bidding. */}
      {isSeller && (
        <LiveGiveaway
          streamId={id}
          isSeller={isSeller}
          userId={user?.id || null}
          username={profile?.username || null}
          isFollower={isFollowingHost}
          isBuyer={isPastBuyer}
          sellerId={stream?.seller_id || null}
          onFollowed={() => setIsFollowingHost(true)}
          open={showGiveaway}
          onClose={() => {
            setShowGiveaway(false);
            setGiveawayComposer(false);
          }}
          hostOpenComposer={giveawayComposer}
          setHostOpenComposer={setGiveawayComposer}
        />
      )}

      {tipOpen && !isSeller && (
        <TipCheckout
          streamId={id}
          streamerName={sellerUsername}
          onClose={() => setTipOpen(false)}
        />
      )}

      {promoteOpen && !isSeller && (
        <PromoteCheckout
          streamId={id}
          streamerName={sellerUsername}
          minAmount={Number((stream as any)?.promotion_min_amount || 1)}
          onClose={() => setPromoteOpen(false)}
        />
      )}

      {promoOverlay && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-[160] w-[min(92vw,420px)] -translate-x-1/2 animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-3 rounded-2xl border border-orange-400/50 bg-gradient-to-r from-orange-500 to-red-600 px-4 py-3 shadow-2xl shadow-orange-500/50">
            <Flame className="h-6 w-6 shrink-0 text-white animate-pulse" />
            <div className="min-w-0 flex-1 text-white">
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-90">
                🔥 Promoted Live
              </div>
              <div className="truncate text-sm font-extrabold">
                @{promoOverlay.username} promoted this for ${promoOverlay.amount.toFixed(2)}
              </div>
              {promoOverlay.message && (
                <div className="mt-0.5 truncate text-xs italic opacity-95">
                  "{promoOverlay.message}"
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tipOverlay && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-[150] -translate-x-1/2 animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-3 rounded-2xl border border-pink-400/50 bg-gradient-to-r from-pink-500 to-rose-600 px-5 py-3 shadow-2xl shadow-pink-500/40">
            <Gift className="h-6 w-6 text-white" />
            <div className="text-white">
              <div className="text-xs opacity-90">@{tipOverlay.username} tipped</div>
              <div className="text-xl font-black">${tipOverlay.amount.toFixed(2)}</div>
              {tipOverlay.message && (
                <div className="mt-0.5 max-w-[260px] text-xs italic opacity-95">
                  "{tipOverlay.message}"
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {shoutoutOverlay && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-[150] -translate-x-1/2 animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-3 rounded-2xl border border-amber-300/60 bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-3 shadow-2xl shadow-amber-500/40">
            <Sparkles className="h-6 w-6 text-white" />
            <div className="text-white">
              <div className="text-xs opacity-90">📣 @{shoutoutOverlay.username} shouted out</div>
              <div className="text-xl font-black">${shoutoutOverlay.amount.toFixed(2)}</div>
              {shoutoutOverlay.message && (
                <div className="mt-0.5 max-w-[280px] text-sm font-semibold italic opacity-95 break-words">
                  "{shoutoutOverlay.message}"
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* K.O. viewer overlay */}
      <KOViewerOverlay
        active={!!stream?.ko_active}
        hostUsername={sellerUsername || "host"}
        hostAvatar={(stream as any)?.host_avatar_url || null}
        message={stream?.ko_message || null}
        destinations={koEnrichedDests}
        isHost={isSeller}
      />

      <KoRequestDialog open={koRequestOpen} onClose={() => setKoRequestOpen(false)} memberId={user?.id} targetStreamId={id} />

      {/* K.O. host modal */}
      {isSeller && stream && (
        <KOModal
          open={koOpen}
          onClose={() => setKoOpen(false)}
          streamId={stream.id}
          hostSellerId={stream.seller_id}
          hostUsername={profile?.username || sellerUsername || ""}
          hostAvatarUrl={profile?.avatar_url ?? null}
          streamLive={stream.status === "live"}
          category={stream.category ?? null}
          acceptsRequests={!!stream.ko_accepts_requests}
          requests={koIncoming.requests}
          onAcceptChange={saveKoAccept}
          destinations={Array.isArray(stream.ko_destinations) ? stream.ko_destinations : []}
          onConfirm={confirmKO}
        />
      )}

      {/* 🆕 Live polish overlays */}
      <HypeBurst lastBidAt={hypeTick} />
      <ComboBadge combo={comboCount} />
      {stream && (
        <div className="pointer-events-auto fixed left-3 top-20 z-30 hidden w-56 sm:block">
          <SupporterLeaderboard streamId={stream.id} />
        </div>
      )}
      {!!isSeller && stream?.status === "live" && stream?.mode !== "show_off" && (
        <SaleEvidenceHud hud={evidence.hud} phrase={evidence.phrase} voiceOn={evidence.voiceOn} voiceSupported={voice.supported} recording={evidence.recording}
          onShoot={() => { void evidence.takePhoto("manual_touch"); }} onSavePhrase={evidence.savePhrase} onVoiceToggle={(on) => { void evidence.setVoiceOn(on); }}
          compact={mobileHost} externalEncoder={usingObs} onExplain={() => setObsGateOpen(true)} inset={{ right: sideW, bottom: bottomPanelHeight + (stacked ? chatStripH : 0) }} />
      )}
      <ObsEvidenceGate open={obsEvidenceApplies && obsGateOpen} acknowledged={obsEvidenceAck} onAcknowledge={setObsEvidenceAck} onClose={() => setObsGateOpen(false)} />
      {soldBanner && (
        <SoldBanner
          triggerKey={soldBanner.key}
          itemName={soldBanner.item}
          winnerUsername={soldBanner.user}
          amount={soldBanner.amount}
        />
      )}

      {/* Pre-B viewer panel (button moved into top toolbar) */}
      {stream && !isSeller && stream.mode !== "show_off" && !ended && prebidOpen && (
        <PreBidPanel streamId={id} onClose={() => setPrebidOpen(false)} />
      )}
      {/* Pre-B host queue panel (button moved into top toolbar) */}
      {stream && isSeller && stream.mode !== "show_off" && !ended && queueOpen && (
        <div className="fixed bottom-24 right-2 z-40 w-[min(92vw,360px)] md:bottom-28">
          <AuctionQueuePanel
            streamId={id}
            hostId={stream.seller_id}
            isHost={true}
            auctionLive={auctionLive}
            onStart={async (item) => {
              await quickStartAuction({
                item: item.title,
                start: String(item.starting_bid),
                timer: String(item.duration_seconds),
                buyNow: item.snipe_price ? String(item.snipe_price) : "",
              });
              setQueueOpen(false);
            }}
          />
        </div>
      )}
      {cardGate.Modal}
      {failedOrder && !fixPaymentOpen && (
        <button
          onClick={() => setFixPaymentOpen(true)}
          className="fixed bottom-24 right-4 z-[180] inline-flex items-center gap-2 rounded-full bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-2xl ring-2 ring-rose-400/60 animate-pulse hover:bg-rose-500"
          aria-label="Fix failed payment"
        >
          ⚠️ Fix payment · ${failedOrder.amount.toFixed(2)}
        </button>
      )}
      <FixPaymentModal
        order={fixPaymentOpen && failedOrder ? { ...failedOrder, showTitle: stream?.title ?? null } : null}
        onClose={() => setFixPaymentOpen(false)}
        onResolved={() => { setFailedOrder(null); setFixPaymentOpen(false); smartCheckout.refresh(); }}
      />
      {!isSeller && id && user && (
        <LiveSmartCheckoutBuyer streamId={id} smart={smartCheckout} onAddCard={() => cardGate.requireCard()}
          onFix={(o) => { setFailedOrder(o); setFixPaymentOpen(true); }} />
      )}
    </div>
  );
}
