import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Radio, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { LivePlayer } from "@/components/LivePlayer";
import type { HlsVideoMetrics } from "@/components/HlsPlayer";
import type { PlaybackState } from "@/lib/playbackState";
import type { LivePlaybackStatus, LiveSource } from "@/lib/whepPlayback";
import { focusTransform, type Rect } from "@/lib/liveCameraView";
import { backgroundAudioAllowed, livePageHandlers, liveSession, liveVideoElement, miniPlayerAllowed, miniPlayerCompactOn, type LiveSessionState } from "@/lib/liveSession";

const serverState: LiveSessionState = { session: null, onPage: false, muted: true, audioOnly: false, focus: null, pageStyle: null, pageClassName: null };
export const useLiveSession = () => useSyncExternalStore(liveSession.subscribe, liveSession.get, () => serverState);

/** The element the one player is drawn into. It is moved between the show page and the mini-player, never recreated. */
let stage: HTMLDivElement | null = null;
function stageElement(): HTMLDivElement {
  if (!stage) { stage = document.createElement("div"); stage.style.width = "100%"; stage.style.height = "100%"; stage.dataset["liveStage"] = ""; }
  return stage;
}
function showStageIn(slot: HTMLElement | null) {
  if (!slot) return;
  const el = stageElement();
  if (el.parentElement === slot) return;
  // moveBefore keeps a playing video running where the browser has it; appendChild is followed by play() below.
  const move = (slot as unknown as { moveBefore?: (node: Node, before: Node | null) => void }).moveBefore;
  try { if (move && el.isConnected) move.call(slot, el, null); else slot.appendChild(el); } catch { slot.appendChild(el); }
  for (const video of el.querySelectorAll("video")) if (video.paused && (video.srcObject || video.currentSrc)) void video.play().catch(() => {});
}

/**
 * Show-page slot for the shared player. Same props the page used to give LivePlayer; `keepWhenLeaving` says whether
 * the show may continue in the floating window after the buyer goes to another page.
 */
export function LiveVideoSlot({ streamId, title, hlsUrl, keepWhenLeaving, muted, audioOnly = false, onAudioOnlyChange, focus, className, style, onVideoMetrics, onPlaybackState, onStatus }: {
  streamId: string;
  title: string;
  hlsUrl: string;
  keepWhenLeaving: boolean;
  muted: boolean;
  /** Listen without the picture; the buyer can switch back at any time. */
  audioOnly?: boolean;
  onAudioOnlyChange?: (on: boolean, reason?: 'unavailable') => void;
  focus: Rect | null;
  className?: string;
  style?: CSSProperties;
  onVideoMetrics?: (metrics: HlsVideoMetrics) => void;
  onPlaybackState?: (state: PlaybackState) => void;
  onStatus?: (status: LivePlaybackStatus, source: LiveSource | null) => void;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const keep = useRef(keepWhenLeaving);
  keep.current = keepWhenLeaving;
  livePageHandlers.current = { ...(onVideoMetrics ? { onVideoMetrics } : {}), ...(onPlaybackState ? { onPlaybackState } : {}), ...(onStatus ? { onStatus } : {}), ...(onAudioOnlyChange ? { onAudioOnlyChange } : {}) };
  useLayoutEffect(() => { liveSession.open({ streamId, hlsUrl, title }); showStageIn(slot.current); }, [streamId, hlsUrl, title]);
  useEffect(() => { liveSession.setPage({ muted, audioOnly, focus, pageStyle: style ?? null, pageClassName: className ?? null }); }, [muted, audioOnly, focus, style, className]);
  useEffect(() => () => {
    // Still on the show's own address means the picture was taken away (ended, paused, access removed), not a page change.
    const samePage = typeof window !== "undefined" && window.location.pathname === `/live/${streamId}`;
    if (keep.current && !samePage) liveSession.leavePage(); else liveSession.close();
  }, [streamId]);
  return <div ref={slot} className="h-full w-full" data-live-slot="page" />;
}

type ShowFacts = { title: string | null; current_bid: number | null; current_item: string | null; ends_at: string | null; status: string | null };

/** Mounted once at the app root: owns the player and shows the floating window when the buyer browses elsewhere. */
export function LiveSessionHost() {
  const state = useLiveSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const session = state.session;
  const floating = !!session && !state.onPage && miniPlayerAllowed(pathname, session.streamId);
  const compactPage = miniPlayerCompactOn(pathname);
  const [minimized, setMinimized] = useState(false);
  const small = minimized || compactPage;
  const miniSlot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [facts, setFacts] = useState<ShowFacts | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [miniArea, setMiniArea] = useState({ w: 0, h: 0 });
  const [picture, setPicture] = useState({ w: 1280, h: 720 });
  const [hiddenMute, setHiddenMute] = useState(false);

  // A session that is neither on its page nor allowed to float here (another show opened, broadcasting, sign-in) ends.
  // Its own show page is about to take the player back, so that one waits a moment instead of closing at once.
  useEffect(() => {
    if (!session || state.onPage || miniPlayerAllowed(pathname, session.streamId)) return;
    if (pathname !== `/live/${session.streamId}`) { liveSession.close(); return; }
    const timer = window.setTimeout(() => { if (!liveSession.get().onPage) liveSession.close(); }, 6000);
    return () => window.clearTimeout(timer);
  }, [session, state.onPage, pathname]);
  useLayoutEffect(() => { if (floating) showStageIn(miniSlot.current); }, [floating, small]);
  useEffect(() => { if (!floating) { setMinimized(false); setPosition(null); } }, [floating]);

  // Auction figures stay in step while floating, and the window closes by itself when the seller ends the show.
  useEffect(() => {
    if (!floating || !session) { setFacts(null); return; }
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase.from("live_streams").select("title,current_bid,current_item,ends_at,status").eq("id", session.streamId).maybeSingle();
      if (cancelled || !data) return;
      setFacts(data as ShowFacts);
      if ((data as ShowFacts).status === "ended") { liveSession.close(); toast.message("The live show has ended."); }
    };
    void load();
    const poll = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 3000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { cancelled = true; window.clearInterval(poll); window.clearInterval(tick); };
  }, [floating, session]);

  useEffect(() => {
    const el = miniSlot.current;
    if (!floating || small || !el || typeof ResizeObserver === "undefined") return;
    const measure = () => { const r = el.getBoundingClientRect(); setMiniArea({ w: r.width, h: r.height }); const v = liveVideoElement.current; if (v && v.videoWidth > 0) setPicture({ w: v.videoWidth, h: v.videoHeight }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [floating, small]);

  // Background sound: on unless the buyer turned it off on this device. Nothing is ever bid or bought from here.
  useEffect(() => {
    if (!session) { setHiddenMute(false); return; }
    const onVisibility = () => setHiddenMute(document.visibilityState === "hidden" && !backgroundAudioAllowed(window.localStorage));
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [session]);
  // Lock-screen and headset controls: play and pause mean sound on and off for a live show.
  useEffect(() => {
    if (!session || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const media = navigator.mediaSession;
    try {
      media.metadata = new MediaMetadata({ title: session.title || "Live show", artist: "PullBid Live" });
      media.playbackState = state.muted ? "paused" : "playing";
      media.setActionHandler("play", () => liveSession.setMuted(false));
      media.setActionHandler("pause", () => liveSession.setMuted(true));
      media.setActionHandler("stop", () => liveSession.close());
    } catch { /* not supported on this device */ }
    return () => { try { media.metadata = null; media.playbackState = "none"; for (const action of ["play", "pause", "stop"] as const) media.setActionHandler(action, null); } catch { /* nothing to clear */ } };
  }, [session, state.muted]);

  const drag = useRef<{ dx: number; dy: number; moved: boolean; startX: number; startY: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button,a")) return;
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    drag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top, moved: false, startX: e.clientX, startY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current, box = frame.current?.getBoundingClientRect();
    if (!d || !box) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    d.moved = true;
    setPosition({ x: Math.min(Math.max(4, e.clientX - d.dx), window.innerWidth - box.width - 4), y: Math.min(Math.max(4, e.clientY - d.dy), window.innerHeight - box.height - 4) });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && session) void navigate({ to: "/live/$id", params: { id: session.streamId } });
  };

  const onMetrics = useCallback((m: HlsVideoMetrics) => livePageHandlers.current.onVideoMetrics?.(m), []);
  const onPlayback = useCallback((s: PlaybackState) => livePageHandlers.current.onPlaybackState?.(s), []);
  const onStatus = useCallback((status: LivePlaybackStatus, source: LiveSource | null) => livePageHandlers.current.onStatus?.(status, source), []);
  // The switch back to video lives inside the player, so it works on the show page and in the floating window alike.
  const onAudioOnly = useCallback((on: boolean, reason?: 'unavailable') => { liveSession.setAudioOnly(on); livePageHandlers.current.onAudioOnlyChange?.(on, reason); }, []);
  const setVideo = useCallback((video: HTMLVideoElement | null) => { liveVideoElement.current = video; }, []);

  if (!ready || !session) return null;
  const miniStyle: CSSProperties = state.focus && miniArea.w > 0
    ? (() => { const t = focusTransform(miniArea, picture, state.focus); return { objectFit: "contain", transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})`, transformOrigin: "0 0" }; })()
    : { objectFit: "contain" };
  const style = state.onPage ? state.pageStyle ?? undefined : miniStyle;
  const remaining = facts?.ends_at ? new Date(facts.ends_at).getTime() - now : 0;
  const bid = Number(facts?.current_bid ?? 0);
  const title = facts?.title || session.title || "Live show";

  return <>
    {createPortal(
      <LivePlayer ref={setVideo} hlsUrl={session.hlsUrl} muted={state.muted || hiddenMute} className={state.onPage ? state.pageClassName ?? "h-full w-full" : "h-full w-full"} {...(style ? { style } : {})} preview={!state.onPage} audioOnly={state.audioOnly} onAudioOnlyChange={onAudioOnly}
        onVideoMetrics={onMetrics} onPlaybackState={onPlayback} onStatus={onStatus} />,
      stageElement(),
    )}
    {floating && (
      <div ref={frame} role="region" aria-label="Live show mini-player" data-testid="live-mini-player"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; }}
        className={`fixed z-[60] touch-none select-none overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl ${small ? "w-56" : "w-48 sm:w-72"}`}
        style={position ? { left: position.x, top: position.y } : compactPage ? { left: 12, top: "calc(env(safe-area-inset-top) + 4.5rem)" } : { right: 12, bottom: "calc(env(safe-area-inset-bottom) + 5.5rem)" }}>
        <div className={small ? "h-0 overflow-hidden" : "relative aspect-video cursor-pointer overflow-hidden bg-black"}>
          <div ref={miniSlot} className="h-full w-full" data-live-slot="mini" />
          {!small && <span className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-live px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-live-foreground"><span className="h-1.5 w-1.5 rounded-full bg-live-foreground" />Live</span>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 px-2 py-1.5">
          <Link to="/live/$id" params={{ id: session.streamId }} className="min-w-0" aria-label={`Return to ${title}`}>
            <p className="flex items-center gap-1 truncate text-xs font-bold">{small && <Radio className="h-3.5 w-3.5 shrink-0 text-live" aria-hidden />}<span className="truncate">{title}</span></p>
            <p className="truncate text-[11px] tabular-nums text-muted-foreground">
              {facts ? <>{bid > 0 ? `Bid $${bid.toFixed(2)}` : "No bid yet"}{remaining > 0 ? ` · ${Math.floor(remaining / 60000)}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")} left` : ""}</> : "Tap to return to the show"}
            </p>
          </Link>
          <div className="flex shrink-0 items-center">
            <button type="button" onClick={() => liveSession.setMuted(!state.muted)} aria-label={state.muted ? "Unmute" : "Mute"} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted">{state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
            {!compactPage && <button type="button" onClick={() => setMinimized((v) => !v)} aria-label={minimized ? "Show video" : "Minimize"} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted">{minimized ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</button>}
            <button type="button" onClick={() => liveSession.close()} aria-label="Close live show" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
        </div>
      </div>
    )}
  </>;
}
