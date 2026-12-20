import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import { Headphones, Loader2, RefreshCw, Video, WifiOff, Radio } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HlsPlayer, type HlsVideoMetrics } from '@/components/HlsPlayer';
import { playbackHasFrames, type PlaybackState } from '@/lib/playbackState';
import { playbackHasSound, type AudioOnlyDelivery } from '@/lib/audioOnly';
import { readReceiveSample, receiveLines, summarizeReceive, type ReceiveSample } from '@/lib/liveStats';
import { legacyPlaybackState, livePlaybackStatus, liveRetryDelayMs, whepUrlFromHls, type LivePlaybackStatus, type LiveSource } from '@/lib/whepPlayback';

const FIRST_FRAME_MS = 12_000;
const STALL_MS = 8_000;

/**
 * Viewer playback for a live show. Browser broadcasts play over WebRTC and OBS broadcasts over HLS, so this
 * tries WebRTC, then HLS, and keeps trying both for as long as the viewer stays on the page. It reconnects by
 * itself after a dropped connection, a sleeping tab or a network change, and offers a manual retry.
 */
export const LivePlayer = forwardRef<HTMLVideoElement, {
  hlsUrl: string;
  /** Private shows play only through their authorized HLS grant. */
  hlsOnly?: boolean;
  className?: string;
  style?: CSSProperties;
  muted?: boolean;
  /** Small silent preview (Home cards): no status wording, no retry button. */
  preview?: boolean;
  onVideoMetrics?: (metrics: HlsVideoMetrics) => void;
  onPlaybackState?: (state: PlaybackState) => void;
  onStatus?: (status: LivePlaybackStatus, source: LiveSource | null) => void;
  /** The browser refused to start playback with sound, so the video is playing silently: the page must offer its "tap for sound" control again. */
  onSoundBlocked?: () => void;
  /**
   * Audio-Only: the viewer listens without loading the picture (their own choice on a weak connection). Video is
   * the default, and the switch back is always offered. It never changes the broadcast or any other viewer.
   */
  audioOnly?: boolean;
  /** Asked to turn Audio-Only on or off. `unavailable` means this show cannot send sound alone, so video carries on. */
  onAudioOnlyChange?: (on: boolean, reason?: 'unavailable') => void;
}>(function LivePlayer({ hlsUrl, hlsOnly = false, className, style, muted = false, preview = false, onVideoMetrics, onPlaybackState, onStatus, onSoundBlocked, audioOnly = false, onAudioOnlyChange }, externalRef) {
  const audioOnlyChange = useRef(onAudioOnlyChange);
  audioOnlyChange.current = onAudioOnlyChange;
  const [audioDelivery, setAudioDelivery] = useState<AudioOnlyDelivery>('sound');
  // Audio-Only is offered only on a show that last played over HLS; a browser-camera show cannot send sound alone.
  const lastSource = useRef<LiveSource | null>(null);
  const rtcVideo = useRef<HTMLVideoElement>(null);
  const hlsVideo = useRef<HTMLVideoElement>(null);
  const [source, setSource] = useState<LiveSource | null>(null);
  const [status, setStatus] = useState<LivePlaybackStatus>('connecting');
  const [attempt, setAttempt] = useState(0);
  const hlsFailed = useRef<() => void>(() => {});
  const hlsLive = useRef<() => void>(() => {});
  const rtcPeer = useRef<RTCPeerConnection | null>(null);
  const lastSample = useRef<ReceiveSample | null>(null);
  const firstFrameMs = useRef<number | null>(null);
  const reconnects = useRef(0);
  // Measurements are shown only when the address ends with ?stats=1, for testing a show on a second device.
  const [showStats, setShowStats] = useState(false);
  const [statLines, setStatLines] = useState<string[]>([]);
  useEffect(() => { try { setShowStats(!preview && new URLSearchParams(window.location.search).get('stats') === '1'); } catch { /* no address to read */ } }, [preview]);
  useEffect(() => {
    if (!showStats) return;
    const read = async () => {
      if (source === 'webrtc' && rtcPeer.current) {
        const sample = await readReceiveSample(rtcPeer.current).catch(() => null);
        if (!sample) return;
        const summary = summarizeReceive(lastSample.current, sample);
        lastSample.current = sample;
        if (summary) setStatLines(['Playing over WebRTC (lowest delay)', ...receiveLines(summary, firstFrameMs.current, reconnects.current)]);
      } else if (source === 'hls' && hlsVideo.current) {
        const video = hlsVideo.current;
        const quality = video.getVideoPlaybackQuality?.();
        const behind = video.dataset['liveDelay'];
        setStatLines([
          'Playing over HLS (show sent from an outside encoder)',
          `Behind the host: ${behind ? `about ${behind} s` : '—'}`,
          `Dropped frames: ${quality && quality.totalVideoFrames > 0 ? `${Math.round((quality.droppedVideoFrames / quality.totalVideoFrames) * 1000) / 10}%` : '—'} · ${video.videoWidth}x${video.videoHeight}`,
          `First picture after: ${firstFrameMs.current === null ? '—' : `${firstFrameMs.current} ms`} · Reconnections: ${reconnects.current}`,
        ]);
      } else setStatLines(['No picture yet']);
    };
    void read();
    const timer = setInterval(() => { void read(); }, 2000);
    return () => clearInterval(timer);
  }, [showStats, source]);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const soundBlocked = useRef(onSoundBlocked);
  soundBlocked.current = onSoundBlocked;

  useImperativeHandle(externalRef, () => (source === 'hls' ? hlsVideo.current : rtcVideo.current) as HTMLVideoElement, [source]);
  useEffect(() => { onPlaybackState?.(legacyPlaybackState(status)); onStatus?.(status, source); }, [status, source, onPlaybackState, onStatus]);
  useEffect(() => {
    const video = rtcVideo.current;
    if (!video) return;
    video.muted = muted;
    // Turning sound on is a tap, which is exactly when the browser allows it: make sure playback is running.
    if (!muted && video.srcObject && video.paused) void video.play().catch(() => { video.muted = true; soundBlocked.current?.(); void video.play().catch(() => {}); });
  }, [muted]);

  useEffect(() => {
    let stopped = false;
    let pc: RTCPeerConnection | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let watch: ReturnType<typeof setInterval> | null = null;
    let cycles = 0;
    let everPlayed = false;
    let wake: (() => void) | null = null;
    const whepUrl = hlsOnly ? null : whepUrlFromHls(hlsUrl);
    const report = (hasFrames: boolean) => { if (!stopped) setStatus(livePlaybackStatus({ hasFrames, everPlayed, cycles, online: typeof navigator === 'undefined' || navigator.onLine !== false })); };
    const closeRtc = () => {
      if (watch) clearInterval(watch); watch = null;
      try { pc?.close(); } catch { /* already closed */ }
      pc = null;
      const video = rtcVideo.current;
      if (video) { try { video.pause(); } catch { /* not playing */ } video.srcObject = null; }
    };
    const startedAt = performance.now();
    const firstPicture = () => { if (!everPlayed) firstFrameMs.current = Math.round(performance.now() - startedAt); else reconnects.current += 1; };
    const pause = (ms: number) => new Promise<void>((resolve) => { wake = resolve; timer = setTimeout(resolve, ms); });
    // In Audio-Only no picture is requested, so "playing" means sound is running rather than frames on screen.
    const playing = (video: HTMLVideoElement, withVideo: boolean) => (withVideo ? playbackHasFrames(video) : playbackHasSound(video) && video.currentTime > 0);

    /** Resolves true once video frames are on screen; false when WebRTC playback is not available right now. */
    const playWebRtc = async (withVideo = !audioOnly): Promise<boolean> => {
      const video = rtcVideo.current;
      if (!whepUrl || !video || typeof RTCPeerConnection === 'undefined') return false;
      const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
      pc = peer;
      const media = new MediaStream();
      if (withVideo) peer.addTransceiver('video', { direction: 'recvonly' });
      peer.addTransceiver('audio', { direction: 'recvonly' });
      peer.ontrack = (event) => {
        if (!media.getTracks().some((t) => t.id === event.track.id)) media.addTrack(event.track);
        if (video.srcObject !== media) video.srcObject = media;
        video.muted = mutedRef.current;
        // Play as close to live as the browser allows: no extra safety delay in front of the picture or the sound.
        try { const receiver = event.receiver as RTCRtpReceiver & { jitterBufferTarget?: number | null; playoutDelayHint?: number | null }; receiver.jitterBufferTarget = 0; receiver.playoutDelayHint = 0; } catch { /* not supported: the browser's default applies */ }
        void video.play().catch(() => { const wanted = !video.muted; video.muted = true; if (wanted) soundBlocked.current?.(); void video.play().catch(() => {}); });
      };
      try {
        await peer.setLocalDescription(await peer.createOffer());
        // Send the request as soon as the browser knows its public route. Waiting for every route (which often ran
        // into the full 1.5 seconds on devices with several network adapters) only delayed the first picture.
        await new Promise<void>((resolve) => {
          if (peer.iceGatheringState === 'complete') return resolve();
          const finish = () => { peer.removeEventListener('icegatheringstatechange', done); peer.removeEventListener('icecandidate', found); resolve(); };
          const done = () => { if (peer.iceGatheringState === 'complete') finish(); };
          const found = (event: RTCPeerConnectionIceEvent) => { if (!event.candidate || event.candidate.type === 'srflx') finish(); };
          peer.addEventListener('icegatheringstatechange', done);
          peer.addEventListener('icecandidate', found);
          setTimeout(finish, 1500);
        });
        if (stopped || pc !== peer) return false;
        const response = await fetch(whepUrl, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: peer.localDescription?.sdp ?? '', cache: 'no-store', referrerPolicy: 'no-referrer' });
        if (!response.ok) return false;
        const answer = await response.text();
        if (stopped || pc !== peer) return false;
        await peer.setRemoteDescription({ type: 'answer', sdp: answer });
      } catch { return false; }
      const started = Date.now();
      while (!stopped && pc === peer && Date.now() - started < FIRST_FRAME_MS) {
        if (playing(video, withVideo)) return true;
        if (peer.connectionState === 'failed' || peer.connectionState === 'closed') return false;
        if (video.paused && video.srcObject) void video.play().catch(() => { const wanted = !video.muted; video.muted = true; if (wanted) soundBlocked.current?.(); void video.play().catch(() => {}); });
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return false;
    };

    /** Stays resolved-pending while frames keep arriving; resolves when the picture stops. */
    const watchWebRtc = () => new Promise<void>((resolve) => {
      const video = rtcVideo.current;
      const peer = pc;
      if (!video || !peer) return resolve();
      let lastTime = video.currentTime;
      let lastProgress = Date.now();
      watch = setInterval(() => {
        if (stopped || pc !== peer) { resolve(); return; }
        if (video.currentTime !== lastTime && playing(video, !audioOnly)) { lastTime = video.currentTime; lastProgress = Date.now(); report(true); }
        else if (video.paused && video.srcObject) void video.play().catch(() => {});
        const dead = peer.connectionState === 'failed' || peer.connectionState === 'closed';
        if (dead || Date.now() - lastProgress > STALL_MS) resolve();
        else if (Date.now() - lastProgress > 2500) report(false);
      }, 500);
    });

    const hlsAvailable = async (): Promise<boolean> => {
      try {
        const response = await fetch(hlsUrl, { cache: 'no-store' });
        if (!response.ok) return false;
        return (await response.text()).includes('#EXTM3U');
      } catch { return false; }
    };
    /** Resolves when HLS playback gives up, so the loop can try WebRTC again. */
    const watchHls = () => new Promise<void>((resolve) => {
      let hlsCounted = false;
      hlsFailed.current = resolve;
      hlsLive.current = () => { if (!hlsCounted) { hlsCounted = true; firstPicture(); } everPlayed = true; cycles = 0; report(true); };
    });

    void (async () => {
      report(false);
      while (!stopped) {
        // Both ways of playing are asked at the same moment, so a show sent from an outside encoder does not wait
        // for the WebRTC answer before its own playback is even looked up.
        const hlsReady = hlsAvailable();
        // The video service refuses a sound-only WebRTC request (measured Dec 20 2026: answer 406), so Audio-Only
        // goes straight to the show's sound-only HLS playlist, which only outside-encoder shows have.
        if (!audioOnly && await playWebRtc()) {
          firstPicture();
          everPlayed = true; cycles = 0;
          rtcPeer.current = pc; lastSample.current = null;
          setSource('webrtc'); report(true);
          await watchWebRtc();
          rtcPeer.current = null;
          closeRtc();
          if (stopped) return;
          report(false);
          continue; // straight back in: the host may only have blinked
        }
        closeRtc();
        if (stopped) return;
        if (await hlsReady) {
          if (stopped) return;
          setSource('hls');
          await watchHls();
          if (stopped) return;
          setSource(null); report(false);
        } else if (audioOnly && whepUrl && audioOnlyChange.current && await playWebRtc(true)) {
          // Sound alone was refused but the show itself plays: Audio-Only is not available here, so the viewer is
          // told and normal video carries on instead of leaving them waiting.
          closeRtc();
          if (stopped) return;
          audioOnlyChange.current(false, 'unavailable');
          return;
        }
        cycles += 1;
        report(false);
        await pause(liveRetryDelayMs(cycles));
      }
    })();

    const nudge = () => { if (timer) clearTimeout(timer); timer = null; wake?.(); report(false); };
    const foreground = () => { if (document.visibilityState === 'visible') nudge(); };
    window.addEventListener('online', nudge);
    window.addEventListener('offline', nudge);
    document.addEventListener('visibilitychange', foreground);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      wake?.(); hlsFailed.current(); hlsFailed.current = () => {}; hlsLive.current = () => {};
      closeRtc();
      window.removeEventListener('online', nudge);
      window.removeEventListener('offline', nudge);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [hlsUrl, hlsOnly, attempt, audioOnly]);
  useEffect(() => { if (source) lastSource.current = source; if (source !== 'hls' || !audioOnly) setAudioDelivery('sound'); }, [source, audioOnly]);

  // Nobody is left on a spinner: after 12 seconds of connecting, Reconnect and Return to Live Shows appear.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (status !== 'connecting' || preview) return;
    const timer = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(timer);
  }, [status, attempt, preview]);

  const wording: Record<Exclude<LivePlaybackStatus, 'live'>, { title: string; note: string }> = {
    connecting: { title: 'Connecting to the show', note: 'This usually takes a few seconds.' },
    reconnecting: { title: 'Reconnecting', note: 'The picture dropped. Your place in the show, your bids and the chat are safe.' },
    waiting: { title: 'Waiting for the host’s video', note: 'The show is open but no picture is arriving yet. This screen will start by itself as soon as it does.' },
    offline: { title: 'You are offline', note: 'Check your internet connection. Playback restarts by itself when you are back online.' },
  };
  return <div className="relative h-full w-full bg-black" data-live-source={source ?? 'none'} data-live-status={status}>
    <video ref={rtcVideo} playsInline autoPlay muted={muted} className={`${className ?? 'h-full w-full'} ${source === 'hls' ? 'hidden' : ''} ${audioOnly ? 'opacity-0' : ''}`} style={style} />
    {source === 'hls' && <HlsPlayer ref={hlsVideo} bare src={hlsUrl} {...(audioOnly ? { className: `${className ?? 'h-full w-full'} opacity-0` } : className ? { className } : {})} {...(style ? { style } : {})} muted={muted} autoPlay audioOnly={audioOnly} onAudioOnlyDelivery={setAudioDelivery} {...(onSoundBlocked ? { onSoundBlocked } : {})}
      {...(onVideoMetrics ? { onVideoMetrics } : {})}
      onPlaybackState={(state) => { if (state === 'live') hlsLive.current(); else if (state === 'failed') hlsFailed.current(); else setStatus((current) => (current === 'live' ? 'reconnecting' : current)); }} />}
    {showStats && statLines.length > 0 && <div data-testid="live-stats" className="pointer-events-none absolute left-2 top-2 z-30 max-w-[92%] rounded-md bg-black/75 p-2 font-mono text-[10px] leading-tight text-white">{statLines.map((line) => <p key={line}>{line}</p>)}</div>}
    {audioOnly && status === 'live' && (preview
      ? <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-1 bg-black text-[10px] font-semibold text-white"><Headphones className="h-4 w-4" aria-hidden /> Audio only</div>
      : <div data-testid="audio-only-panel" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/95 p-6 text-center text-foreground">
          <Headphones className="h-8 w-8" aria-hidden />
          <p className="font-semibold">Audio-Only mode</p>
          <p className="max-w-sm text-sm text-muted-foreground">{audioDelivery === 'sound'
            ? 'You are hearing the show without its picture, which uses far less data. Chat, bidding and the auction work as usual, but you cannot see the item until you switch back.'
            : 'This show cannot send its sound alone, so its smallest picture is loaded and kept hidden. Chat, bidding and the auction work as usual, but you cannot see the item until you switch back.'}</p>
          <Button onClick={() => onAudioOnlyChange?.(false)} data-testid="audio-only-off"><Video className="h-4 w-4" /> Show video</Button>
        </div>)}
    {status !== 'live' && (preview
      ? null
      : <div role="status" aria-live="polite" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/90 p-6 text-center text-foreground">
          {status === 'offline' ? <WifiOff className="h-8 w-8" /> : status === 'waiting' ? <Radio className="h-8 w-8" /> : <Loader2 className="h-8 w-8 animate-spin" />}
          <p className="font-semibold">{wording[status].title}</p>
          <p className="max-w-sm text-sm text-muted-foreground">{wording[status].note}</p>
          {(status === 'waiting' || status === 'offline' || status === 'reconnecting' || slow) && <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => { setSlow(false); setAttempt((value) => value + 1); }}><RefreshCw className="h-4 w-4" /> {status === 'connecting' ? 'Reconnect to Live' : 'Retry now'}</Button>
            <Button asChild variant="outline"><a href="/live">Return to Live Shows</a></Button>
          </div>}
          {onAudioOnlyChange && (audioOnly
            ? <Button variant="outline" onClick={() => onAudioOnlyChange(false)}><Video className="h-4 w-4" /> Show video</Button>
            : (status === 'reconnecting' || slow) && !hlsOnly && lastSource.current === 'hls' && <Button variant="outline" onClick={() => onAudioOnlyChange(true)} data-testid="audio-only-offer"><Headphones className="h-4 w-4" /> Listen without video</Button>)}
          {slow && status === 'connecting' && <p className="max-w-sm text-xs text-muted-foreground">This is taking longer than usual. It keeps trying by itself; you can also reconnect or go back.</p>}
        </div>)}
  </div>;
});
