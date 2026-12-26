import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Camera, Loader2, RefreshCcw, Video, VideoOff } from "lucide-react";
import { isPhoneCameraToken, phoneAuthorizationExpiry, phoneCameraTokenHash, phoneConnectionNeedsCleanup, PHONE_CHANNEL_TIMEOUT_MS, PHONE_DISCONNECT_GRACE_MS, PHONE_REVALIDATE_MS } from '@/lib/phoneCameraSecurity';

const DESCRIPTION = 'Securely send a phone camera to an authorized live PullBidLive studio session.';
export const Route = createFileRoute("/join-cam/$streamId/$token")({
  head: () => ({ meta: [
    { title: "Join as camera — PullBidLive" },
    { name: 'description', content: DESCRIPTION },
    { property: 'og:title', content: 'Join as camera — PullBidLive' },
    { property: 'og:description', content: DESCRIPTION },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: JoinCam,
});

function JoinCam() {
  const { streamId, token } = Route.useParams();
  const [status, setStatus] = useState<"idle" | "asking" | "connecting" | "live" | "error" | "ended">("idle");
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("environment");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revalidateRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const generationRef = useRef(0);

  function cleanup() {
    generationRef.current += 1;
    for (const ref of [expiryTimerRef, disconnectTimerRef]) {
      if (ref.current) clearTimeout(ref.current);
      ref.current = null;
    }
    if (revalidateRef.current) clearInterval(revalidateRef.current);
    revalidateRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    try { pcRef.current?.close(); } catch { /* best-effort cleanup */ }
    pcRef.current = null;
    if (channelRef.current) {
      try { supabase.removeChannel(channelRef.current); } catch { /* best-effort cleanup */ }
      channelRef.current = null;
    }
  }
  useEffect(() => () => cleanup(), []);

  async function authorize() {
    if (!isPhoneCameraToken(token)) return null;
    const tokenHash = await phoneCameraTokenHash(token);
    const { data, error: authorizationError } = await (supabase.rpc as any)('authorize_phone_camera', {
      _stream_id: streamId,
      _token_hash: tokenHash,
    });
    if (authorizationError) return null;
    return phoneAuthorizationExpiry(data);
  }

  function endDisconnected(message: string) {
    cleanup();
    setError(message);
    setStatus('ended');
  }

  function scheduleExpiry(expiresAt: string, generation: number) {
    if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current);
    expiryTimerRef.current = setTimeout(() => {
      if (generationRef.current === generation) endDisconnected('This camera link expired. Ask the host for a new one.');
    }, Math.max(0, Date.parse(expiresAt) - Date.now()));
  }

  async function start() {
    cleanup();
    const generation = generationRef.current;
    setError(null);
    setStatus('connecting');
    try {
      const expiresAt = await authorize();
      if (!expiresAt) throw new Error('This camera link is invalid, expired, revoked, or the stream is not live.');
      if (generationRef.current !== generation) return;
      scheduleExpiry(expiresAt, generation);
      setStatus('asking');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (generationRef.current !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setStatus('connecting');

      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const channel = supabase.channel(`phone-cam:${streamId}:${token}`, {
        config: { broadcast: { self: false, ack: false } },
      });
      channelRef.current = channel;

      pc.onicecandidate = (event) => {
        if (event.candidate) void channel.send({ type: 'broadcast', event: 'ice-phone', payload: { candidate: event.candidate.toJSON() } });
      };
      pc.onconnectionstatechange = () => {
        if (generationRef.current !== generation) return;
        if (pc.connectionState === 'connected') {
          if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = null;
          setStatus('live');
          return;
        }
        if (!phoneConnectionNeedsCleanup(pc.connectionState)) return;
        setStatus('connecting');
        if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = setTimeout(() => {
          if (generationRef.current === generation) endDisconnected('Phone camera disconnected. Reconnect with an authorized link.');
        }, PHONE_DISCONNECT_GRACE_MS);
      };
      channel.on('broadcast', { event: 'answer' }, async ({ payload }) => {
        try { await pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp }); }
        catch { if (generationRef.current === generation) endDisconnected('The camera handshake failed. Please reconnect.'); }
      });
      channel.on('broadcast', { event: 'ice-host' }, async ({ payload }) => {
        try { await pc.addIceCandidate(payload.candidate); } catch { /* transient ICE race */ }
      });
      channel.on('broadcast', { event: 'revoked' }, () => {
        if (generationRef.current === generation) endDisconnected('The host revoked this camera link.');
      });

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Phone signaling timed out.')), PHONE_CHANNEL_TIMEOUT_MS);
        channel.subscribe((state) => {
          if (state === 'SUBSCRIBED') { clearTimeout(timeout); resolve(); }
          if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') { clearTimeout(timeout); reject(new Error('Phone signaling is unavailable.')); }
        });
      });
      if (generationRef.current !== generation) return;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await channel.send({ type: 'broadcast', event: 'offer', payload: { sdp: offer.sdp } });

      revalidateRef.current = setInterval(async () => {
        if (generationRef.current !== generation) return;
        const currentExpiry = await authorize().catch(() => null);
        if (generationRef.current !== generation) return;
        if (!currentExpiry) endDisconnected('This camera link is no longer authorized or the stream has ended.');
        else scheduleExpiry(currentExpiry, generation);
      }, PHONE_REVALIDATE_MS);
    } catch (cause) {
      if (generationRef.current !== generation) return;
      setError(cause instanceof Error ? cause.message : 'Could not access camera');
      setStatus('error');
      cleanup();
    }
  }

  function flipCamera() {
    setFacing((current) => (current === 'user' ? 'environment' : 'user'));
    if (status === 'live' || status === 'connecting') {
      cleanup();
      setTimeout(() => { void start(); }, 100);
    }
  }

  function endSession() {
    if (channelRef.current) void channelRef.current.send({ type: 'broadcast', event: 'phone-ended', payload: {} });
    cleanup();
    setStatus('ended');
  }

  return (
    <div className="flex min-h-screen flex-col bg-black pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <p className="text-sm font-bold">Phone camera</p>
          <p className="text-[10px] text-white/60">Private, expiring host link</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${status === 'live' ? 'bg-red-500' : status === 'connecting' || status === 'asking' ? 'bg-amber-500' : status === 'error' ? 'bg-destructive' : status === 'ended' ? 'bg-white/20' : 'bg-white/10'}`}>
          {status === 'live' ? '● LIVE' : status === 'connecting' ? 'Connecting…' : status === 'asking' ? 'Camera permission…' : status === 'error' ? 'Error' : status === 'ended' ? 'Ended' : 'Ready'}
        </span>
      </header>
      <div className="relative flex flex-1 items-center justify-center">
        <video ref={videoRef} className="h-full w-full object-contain" muted playsInline autoPlay />
        {status === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-6 text-center">
            <Camera className="h-10 w-10 text-primary" />
            <h1 className="text-lg font-bold">Send your phone camera to the live stream</h1>
            <p className="text-xs text-white/70">The link is checked before camera access and again while connected.</p>
            <button onClick={() => { void start(); }} className="mt-2 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"><Video className="h-4 w-4" /> Start camera</button>
          </div>
        )}
        {(status === 'asking' || status === 'connecting') && <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50"><Loader2 className="h-8 w-8 animate-spin" /></div>}
        {(status === 'error' || status === 'ended') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
            <p className="text-sm font-bold text-destructive">{status === 'error' ? 'Couldn’t start camera' : 'Disconnected'}</p>
            <p className="max-w-xs text-xs text-white/70">{error}</p>
            <button onClick={() => { void start(); }} className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Reconnect</button>
          </div>
        )}
      </div>
      {(status === 'live' || status === 'connecting') && (
        <footer className="flex items-center justify-center gap-3 border-t border-white/10 p-3">
          <button onClick={flipCamera} className="flex flex-col items-center gap-0.5 rounded-xl bg-white/10 px-4 py-2 text-[10px] font-bold"><RefreshCcw className="h-4 w-4" /> Flip</button>
          <button onClick={endSession} className="flex flex-col items-center gap-0.5 rounded-xl bg-destructive px-4 py-2 text-[10px] font-bold text-destructive-foreground"><VideoOff className="h-4 w-4" /> End</button>
        </footer>
      )}
    </div>
  );
}
