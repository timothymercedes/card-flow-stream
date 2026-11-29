import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { answerPhoneOffer, closePhoneSession } from '@/lib/phoneCameraLifecycle';

/**
 * Host-side phone-as-camera signaling.
 *
 * - Generates a short token + join URL the host shows as QR / link.
 * - Listens on a Supabase realtime broadcast channel for an SDP offer
 *   from the phone, answers it, exchanges ICE, and yields the resulting
 *   inbound MediaStream via `onStream`.
 *
 * This uses Supabase Realtime as a free, RLS-bypassing signaling bus.
 * The actual media flows peer-to-peer over WebRTC (with public STUN).
 */

type Pending = {
  token: string;
  pc: RTCPeerConnection;
  channel: ReturnType<typeof supabase.channel>;
};

export function usePhoneCamera(opts: {
  streamId: string;
  onStream: (stream: MediaStream, label: string) => void;
}) {
  const { streamId, onStream } = opts;
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const [status, setStatus] = useState<"idle" | "waiting" | "connecting" | "live" | "error">("idle");
  const onStreamRef = useRef(onStream);
  useEffect(() => { onStreamRef.current = onStream; }, [onStream]);

  const startSession = useCallback(() => {
    closePhoneSession(pendingRef.current, channel => supabase.removeChannel(channel));
    pendingRef.current = null;
    // 6-char token, easy enough for a short URL or QR.
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const channelName = `phone-cam:${streamId}:${token}`;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
    });

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (stream) {
        setStatus("live");
        onStreamRef.current(stream, `Phone (${token.slice(0, 6)})`);
      }
    };

    const channel = supabase.channel(channelName, {
      config: { broadcast: { self: false, ack: false } },
    });

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        channel.send({
          type: "broadcast",
          event: "ice-host",
          payload: { candidate: ev.candidate.toJSON() },
        });
      }
    };

    channel.on("broadcast", { event: "offer" }, async ({ payload }) => {
      try {
        setStatus("connecting");
        await answerPhoneOffer(pc, channel, payload.sdp);
      } catch {
        setStatus("error");
      }
    });

    channel.on("broadcast", { event: "ice-phone" }, async ({ payload }) => {
      try { await pc.addIceCandidate(payload.candidate); } catch {}
    });

    channel.subscribe((s) => {
      if (s === "SUBSCRIBED") setStatus("waiting");
    });

    const session = { token, pc, channel };
    pendingRef.current = session;
    setPending(session);
    return token;
  }, [streamId]);

  const cancelSession = useCallback(() => {
    closePhoneSession(pendingRef.current, channel => supabase.removeChannel(channel));
    pendingRef.current = null;
    setPending(null);
    setStatus("idle");
  }, []);

  // Close the actual current peer on stream changes and unmount, not the initial null state.
  useEffect(() => () => {
    closePhoneSession(pendingRef.current, channel => supabase.removeChannel(channel));
    pendingRef.current = null;
  }, [streamId]);

  const joinUrl = pending
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/join-cam/${streamId}/${pending.token}`
    : null;

  return { startSession, cancelSession, status, token: pending?.token ?? null, joinUrl };
}
