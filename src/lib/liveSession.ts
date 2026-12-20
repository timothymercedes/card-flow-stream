// The one live show a buyer is watching. A single player (LiveSessionHost, mounted once at the app root) owns the
// video connection; the show page and the floating mini-player only decide where that player is shown. Moving
// between pages therefore never opens a second connection and never restarts the picture or the sound.
import type { CSSProperties } from "react";
import type { HlsVideoMetrics } from "@/components/HlsPlayer";
import type { PlaybackState } from "@/lib/playbackState";
import type { LivePlaybackStatus, LiveSource } from "@/lib/whepPlayback";
import type { Rect } from "@/lib/liveCameraView";

export type LiveSession = { streamId: string; hlsUrl: string; title: string };
export type LivePageHandlers = {
  onVideoMetrics?: (metrics: HlsVideoMetrics) => void;
  onPlaybackState?: (state: PlaybackState) => void;
  onStatus?: (status: LivePlaybackStatus, source: LiveSource | null) => void;
  onAudioOnlyChange?: (on: boolean, reason?: 'unavailable') => void;
};
export type LiveSessionState = {
  session: LiveSession | null;
  /** Where the player is shown: on the show page, or floating while the buyer browses. */
  onPage: boolean;
  muted: boolean;
  /** The buyer chose to listen without the picture (weak connection). Video is the default for every new show. */
  audioOnly: boolean;
  /** The camera the buyer enlarged, as an area of the combined picture; null shows the seller's layout. */
  focus: Rect | null;
  pageStyle: CSSProperties | null;
  pageClassName: string | null;
};

export const BACKGROUND_AUDIO_KEY = "pb-live-background-audio";
const initial: LiveSessionState = { session: null, onPage: false, muted: true, audioOnly: false, focus: null, pageStyle: null, pageClassName: null };
let state = initial;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const set = (patch: Partial<LiveSessionState>) => {
  const next = { ...state, ...patch };
  if ((Object.keys(patch) as (keyof LiveSessionState)[]).every((k) => Object.is(state[k], next[k]))) return;
  state = next;
  emit();
};

/** Callbacks of the show page currently on screen. Kept outside the state: changing them must not redraw anything. */
export const livePageHandlers: { current: LivePageHandlers } = { current: {} };
/** The video element that is playing, for picture-in-picture and measurements. */
export const liveVideoElement: { current: HTMLVideoElement | null } = { current: null };

/** Whether the mini-player may show on a page. It stays out of the way of payment, sign-in and broadcasting. */
export function miniPlayerAllowed(pathname: string, streamId: string | null): boolean {
  if (!streamId) return false;
  if (pathname === `/live/${streamId}`) return false;
  return !/^\/(live\/[^/]+|studio|sell|go-live|obs-hub|showoff|auth|reset-password|reels)(\/|$)/.test(pathname);
}
/** Pages where the floating window shrinks to its small bar so it cannot cover a payment or cart button. */
export function miniPlayerCompactOn(pathname: string): boolean {
  return /^\/(checkout|cart|bazaar\/(cart|checkout)|orders\/[^/]+\/pay|pay)(\/|$)/.test(pathname) || /checkout/.test(pathname);
}
/** Device setting, on unless the buyer turned it off. */
export function backgroundAudioAllowed(store: Pick<Storage, "getItem"> | null | undefined): boolean {
  try { return store?.getItem(BACKGROUND_AUDIO_KEY) !== "off"; } catch { return true; }
}

export const liveSession = {
  get: () => state,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  /** The show page starts (or re-joins) the session. The same show keeps its connection, sound choice and camera. */
  open(session: LiveSession) {
    const same = state.session?.streamId === session.streamId && state.session.hlsUrl === session.hlsUrl;
    set(same ? { session: state.session?.title === session.title ? state.session : session, onPage: true } : { session, onPage: true, muted: true, audioOnly: false, focus: null });
  },
  setPage(patch: { muted?: boolean; audioOnly?: boolean; focus?: Rect | null; pageStyle?: CSSProperties | null; pageClassName?: string | null }) { set(patch); },
  /** The buyer went to another page: keep playing in the floating window. */
  leavePage() { livePageHandlers.current = {}; set({ onPage: false, pageStyle: null, pageClassName: null }); },
  setMuted(muted: boolean) { set({ muted }); },
  setAudioOnly(audioOnly: boolean) { set({ audioOnly }); },
  /** The buyer closed it, left the show on purpose, or the show ended. */
  close() { livePageHandlers.current = {}; liveVideoElement.current = null; if (state.session || state.onPage) { state = initial; emit(); } },
};
