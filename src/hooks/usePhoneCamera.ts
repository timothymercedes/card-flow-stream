import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { answerPhoneOffer, closePhoneSession } from '@/lib/phoneCameraLifecycle';
import { createPhoneCameraToken, phoneAuthorizationExpiry, phoneCameraTokenHash, phoneConnectionNeedsCleanup, PHONE_DISCONNECT_GRACE_MS } from '@/lib/phoneCameraSecurity';

/** Host-side phone signaling. Raw bearer tokens stay in the URL; only hashes enter the backend. */
type Pending = {
  token: string;
  pc: RTCPeerConnection;
  channel: ReturnType<typeof supabase.channel>;
  expiresAt: string;
};

export function usePhoneCamera(opts: {
  streamId: string;
  streamStatus?: string;
  onStream: (stream: MediaStream, label: string) => void;
}) {
  const { streamId, streamStatus, onStream } = opts;
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<"idle" | "waiting" | "connecting" | "live" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const onStreamRef = useRef(onStream);
  useEffect(() => { onStreamRef.current = onStream; }, [onStream]);

  const clearTimers = useCallback(() => {
    if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current);
    if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
    expiryTimerRef.current = null;
    disconnectTimerRef.current = null;
  }, []);

  const closeLocal = useCallback((notify: boolean) => {
    const current = pendingRef.current;
    clearTimers();
    if (current && notify) {
      void current.channel.send({ type: 'broadcast', event: 'revoked', payload: {} });
    }
    closePhoneSession(current, channel => supabase.removeChannel(channel));
    pendingRef.current = null;
    setPending(null);
  }, [clearTimers]);

  const revokeRemote = useCallback(async () => {
    const { error: revokeError } = await (supabase.rpc as any)('revoke_phone_camera_session', { _stream_id: streamId });
    return !revokeError;
  }, [streamId]);

  const failSession = useCallback(async (message: string) => {
    closeLocal(true);
    setStatus('error');
    setError(message);
    await revokeRemote();
  }, [closeLocal, revokeRemote]);

  const cancelSession = useCallback(async () => {
    closeLocal(true);
    setStatus('idle');
    setError(null);
    const revoked = await revokeRemote();
    if (!revoked) {
      setStatus('error');
      setError('Phone link closed locally, but server revocation could not be confirmed.');
      return false;
    }
    return true;
  }, [closeLocal, revokeRemote]);

  const startSession = useCallback(async () => {
    if (streamStatus === 'ended') {
      setStatus('error');
      setError('This stream has ended.');
      return null;
    }
    if (pendingRef.current) await cancelSession();
    setStatus('connecting');
    setError(null);
    const token = createPhoneCameraToken();
    try {
      const tokenHash = await phoneCameraTokenHash(token);
      const { data, error: startError } = await (supabase.rpc as any)('start_phone_camera_session', {
        _stream_id: streamId,
        _token_hash: tokenHash,
      });
      if (startError) throw new Error('Phone camera privacy setup is unavailable. Please retry later.');
      const expiresAt = phoneAuthorizationExpiry(data);
      if (!expiresAt) throw new Error('The phone camera session could not be authorized.');

      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      const channel = supabase.channel(`phone-cam:${streamId}:${token}`, {
        config: { broadcast: { self: false, ack: false } },
      });
      const session: Pending = { token, pc, channel, expiresAt };
      pendingRef.current = session;
      setPending(session);

      expiryTimerRef.current = setTimeout(() => {
        if (pendingRef.current === session) void failSession('The phone camera link expired.');
      }, Math.max(0, Date.parse(expiresAt) - Date.now()));

      pc.ontrack = (event) => {
        if (pendingRef.current !== session) return;
        const media = event.streams[0];
        if (!media) return;
        if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = null;
        setStatus('live');
        onStreamRef.current(media, `Phone (${token.slice(0, 6)})`);
      };
      pc.onconnectionstatechange = () => {
        if (pendingRef.current !== session) return;
        if (pc.connectionState === 'connected') {
          if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = null;
          return;
        }
        if (!phoneConnectionNeedsCleanup(pc.connectionState)) return;
        setStatus('connecting');
        if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = setTimeout(() => {
          if (pendingRef.current === session) void failSession('Phone camera disconnected. Pair again to reconnect.');
        }, PHONE_DISCONNECT_GRACE_MS);
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) void channel.send({ type: 'broadcast', event: 'ice-host', payload: { candidate: event.candidate.toJSON() } });
      };
      channel.on('broadcast', { event: 'offer' }, async ({ payload }) => {
        if (pendingRef.current !== session) return;
        try {
          setStatus('connecting');
          await answerPhoneOffer(pc, channel, payload.sdp);
        } catch {
          await failSession('The phone camera handshake failed. Please pair again.');
        }
      });
      channel.on('broadcast', { event: 'ice-phone' }, async ({ payload }) => {
        try { await pc.addIceCandidate(payload.candidate); } catch { /* transient ICE race */ }
      });
      channel.on('broadcast', { event: 'phone-ended' }, () => {
        if (pendingRef.current === session) void failSession('The phone ended its camera session.');
      });
      channel.subscribe((state) => {
        if (pendingRef.current !== session) return;
        if (state === 'SUBSCRIBED') setStatus('waiting');
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') void failSession('Phone signaling is unavailable. Please retry.');
      });
      return token;
    } catch (cause) {
      closeLocal(true);
      setStatus('error');
      setError(cause instanceof Error ? cause.message : 'Could not create a phone camera session.');
      await revokeRemote();
      return null;
    }
  }, [streamId, streamStatus, cancelSession, closeLocal, failSession, revokeRemote]);

  useEffect(() => {
    if ((streamStatus === 'ended' || streamStatus === 'paused') && pendingRef.current) void cancelSession();
  }, [streamStatus, cancelSession]);

  useEffect(() => () => {
    const active = pendingRef.current;
    closeLocal(true);
    if (active) void revokeRemote();
  }, [streamId, closeLocal, revokeRemote]);

  const joinUrl = pending && typeof window !== 'undefined'
    ? `${window.location.origin}/join-cam/${streamId}/${pending.token}`
    : null;

  return { startSession, cancelSession, status, error, token: pending?.token ?? null, joinUrl, expiresAt: pending?.expiresAt ?? null };
}
