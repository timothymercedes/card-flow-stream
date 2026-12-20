import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { waitForLiveConnection } from "@/lib/liveConnection";

/**
 * Cloudflare Calls (WebRTC SFU) hook for multi-guest video.
 *
 * - Each peer creates ONE RTCPeerConnection against Cloudflare's SFU.
 * - We publish our local audio+video as named tracks.
 * - We pull every other co-host's tracks and render them in <video> elements.
 * - Track metadata (sessionId + track names) is broadcast via the
 *   `stream_cohost_tracks` Postgres table so peers discover each other.
 *
 * Latency: ~80-150ms glass-to-glass via Cloudflare's anycast SFU.
 */

const SFU_FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cf-calls`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

type CallsSessionResponse = { sessionId: string };
type CallsTracksResponse = {
  sessionDescription?: RTCSessionDescriptionInit;
  requiresImmediateRenegotiation?: boolean;
  tracks?: Array<{ mid?: string | null }>;
};
type CohostTrackRow = {
  user_id: string;
  username: string;
  avatar_url: string | null;
  session_id: string;
  audio_track_name: string | null;
  video_track_name: string | null;
  is_audio_enabled: boolean;
  is_video_enabled: boolean;
};
type PeerConnectionWithRouteMap = RTCPeerConnection & { __midToUser?: Record<string, string> };

async function sfu<T = unknown>(
  path: string,
  init?: RequestInit,
  authMode: "required" | "optional" = "required",
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token && authMode === "required") throw new Error("Not signed in");
  const r = await fetch(`${SFU_FN_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      apikey: ANON_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!r.ok) throw new Error(`Calls API ${path} ${r.status}: ${await r.text()}`);
  return (await r.json()) as T;
}

function isRecoverableCallsSessionError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /\b410\b|session_error|invalid_session_description|Mismatched number of transceivers/i.test(
    message,
  );
}

export type RemoteCohost = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  stream: MediaStream;
  audioEnabled: boolean;
  videoEnabled: boolean;
};

export function useCloudflareCalls(opts: {
  enabled: boolean;
  streamId: string | null;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  /** When true: don't publish local cam/mic — only pull remote cohost tracks (for normal viewers). */
  viewerMode?: boolean;
  /** When true: publish local tracks but do not also pull co-host tracks on this same SFU session. */
  publishOnly?: boolean;
  /** Pre-acquired MediaStream (captured in a user-gesture handler to satisfy mobile autoplay/permission rules). */
  preStream?: MediaStream | null;
}) {
  const { enabled, streamId, userId, username, avatarUrl, viewerMode, publishOnly, preStream } =
    opts;
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotes, setRemotes] = useState<Record<string, RemoteCohost>>({});
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>("new");
  const [sessionGen, setSessionGen] = useState(0);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraZoomRange, setCameraZoomRange] = useState<{
    min: number;
    max: number;
    step: number;
  } | null>(null);
  const [cameraZoom, setCameraZoomState] = useState(1);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreatedAtRef = useRef(0);
  const pulledRef = useRef<Set<string>>(new Set()); // remote sessionIds already pulled
  const remoteStreamsByUserRef = useRef<Map<string, MediaStream>>(new Map());
  const negotiationRef = useRef<Promise<void>>(Promise.resolve());
  const retryRef = useRef(0);

  const refreshCameraDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices?.enumerateDevices?.();
      const cams = (devices || []).filter((d) => d.kind === "videoinput");
      setCameraDevices(cams);
      return cams;
    } catch {
      return [];
    }
  }, []);

  const syncCameraCapabilities = useCallback((stream: MediaStream | null) => {
    const track = stream?.getVideoTracks()[0];
    const capabilities = track?.getCapabilities?.() as any;
    const settings = track?.getSettings?.() as any;
    if (capabilities?.zoom && typeof capabilities.zoom.min === "number") {
      setCameraZoomRange({
        min: Number(capabilities.zoom.min),
        max: Number(capabilities.zoom.max),
        step: Number(capabilities.zoom.step) || 0.1,
      });
      setCameraZoomState(Number(settings?.zoom) || Number(capabilities.zoom.min) || 1);
    } else {
      setCameraZoomRange(null);
      setCameraZoomState(1);
    }
  }, []);

  useEffect(() => {
    refreshCameraDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshCameraDevices);
    return () =>
      navigator.mediaDevices?.removeEventListener?.("devicechange", refreshCameraDevices);
  }, [refreshCameraDevices]);

  const refreshEmptySession = useCallback(
    async (pc: RTCPeerConnection) => {
      if (pc.connectionState !== "new" || pc.localDescription || pc.remoteDescription)
        return sessionIdRef.current;
      const session = await sfu<CallsSessionResponse>(
        "/sessions/new",
        { method: "POST" },
        viewerMode ? "optional" : "required",
      );
      sessionIdRef.current = session.sessionId;
      sessionCreatedAtRef.current = Date.now();
      return session.sessionId as string;
    },
    [viewerMode],
  );

  const waitForSignalingStable = useCallback(async (pc: RTCPeerConnection) => {
    if (pc.signalingState === "stable") return true;
    return new Promise<boolean>((resolve) => {
      const handler = () => {
        if (pc.signalingState === "stable") {
          pc.removeEventListener("signalingstatechange", handler);
          resolve(pc.signalingState === "stable");
        }
      };
      pc.addEventListener("signalingstatechange", handler);
      setTimeout(() => {
        pc.removeEventListener("signalingstatechange", handler);
        resolve(pc.signalingState === "stable");
      }, 8000);
    });
  }, []);

  // ─── Setup: get media, create session, publish tracks, advertise ────────
  useEffect(() => {
    if (!enabled || !streamId) return;
    if (!viewerMode && (!userId || !username)) return;
    setError(null);
    let cancelled = false;
    let dropTimer: ReturnType<typeof setTimeout> | null = null;
    const pulledSessions = pulledRef.current;
    const remoteStreamsByUser = remoteStreamsByUserRef.current;

    (async () => {
      try {
        let local: MediaStream | null = null;

        // Viewers skip mic/cam capture entirely — they only consume.
        if (!viewerMode) {
          if (preStream && preStream.getTracks().length > 0) {
            local = preStream;
          } else {
            local = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: { width: 640, height: 480 },
            });
          }
          if (cancelled) {
            if (local !== preStream) local.getTracks().forEach((t) => t.stop());
            return;
          }
          setLocalStream(local);
          syncCameraCapabilities(local);
        }

        const pc = new RTCPeerConnection({
          iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
          bundlePolicy: "max-bundle",
        });
        pcRef.current = pc;
        const routedPc = pc as PeerConnectionWithRouteMap;

        pc.addEventListener("connectionstatechange", () => {
          if (cancelled) return;
          setConnectionState(pc.connectionState);
          // Reconnect by itself: at once after a failure, and after 6 seconds of a "disconnected" state that
          // does not recover (a network change or a phone waking up). No refresh is ever needed.
          if (dropTimer) { clearTimeout(dropTimer); dropTimer = null; }
          if (pc.connectionState === "connected") {
            retryRef.current = 0; setError(null);
            // Some browsers accept the video cap only once the connection exists, so it is applied again here.
            for (const sender of pc.getSenders()) {
              if (sender.track?.kind !== "video") continue;
              try {
                const params = sender.getParameters();
                params.degradationPreference = "maintain-framerate";
                if (params.encodings?.[0]) params.encodings[0].maxBitrate = 900_000;
                void sender.setParameters(params).catch(() => {});
              } catch { /* the browser's defaults apply */ }
            }
          }
          if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
            const wait = pc.connectionState === "failed" ? Math.min(8000, 500 * 2 ** Math.min(retryRef.current, 4)) : 6000;
            setError("Video connection dropped — reconnecting…");
            dropTimer = setTimeout(() => {
              if (cancelled || pcRef.current !== pc || pc.connectionState === "connected") return;
              retryRef.current += 1;
              setSessionGen((n) => n + 1);
            }, wait);
          }
        });
        pc.ontrack = (ev) => {
          const mid = ev.transceiver.mid;
          const targetUserId = mid ? routedPc.__midToUser?.[mid] : undefined;
          if (!targetUserId) return;
          const ms = remoteStreamsByUserRef.current.get(targetUserId);
          if (ms) {
            if (!ms.getTracks().some((t) => t.id === ev.track.id)) ms.addTrack(ev.track);
            setRemotes((prev) => {
              const remote = prev[targetUserId];
              return remote ? { ...prev, [targetUserId]: { ...remote, stream: ms } } : prev;
            });
          }
        };

        if (local) {
          // Create publish sessions only when we have local tracks to attach.
          // Receive-only viewers create their session lazily right before the
          // first pull, so Cloudflare does not disconnect an idle empty session.
          const session = await sfu<CallsSessionResponse>("/sessions/new", { method: "POST" });
          sessionIdRef.current = session.sessionId;
          sessionCreatedAtRef.current = Date.now();

          // Publishing path (host / cohost)
          const audioTracks = local.getAudioTracks();
          const videoTracks = local.getVideoTracks();
          const publishTracks = [...audioTracks, ...videoTracks];
          const transceivers = publishTracks.map((t) =>
            pc.addTransceiver(t, { direction: "sendonly" }),
          );
          // Up to eight people share a Flex room, and every phone in it receives all of them. A capped rate that
          // keeps motion smooth stops one strong connection from flooding the weaker ones and keeps sound in step.
          for (const tr of transceivers) {
            if (tr.sender.track?.kind !== "video") continue;
            try {
              const params = tr.sender.getParameters();
              params.degradationPreference = "maintain-framerate";
              if (params.encodings?.[0]) params.encodings[0].maxBitrate = 900_000;
              void tr.sender.setParameters(params).catch(() => {});
            } catch { /* the browser's defaults apply */ }
          }
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          const pubBody = {
            sessionDescription: { type: offer.type, sdp: offer.sdp },
            tracks: transceivers.map((tr) => ({
              location: "local",
              mid: tr.mid,
              trackName: `${userId}-${tr.sender.track?.kind}`,
            })),
          };
          const pubResp = await sfu<CallsTracksResponse>(
            `/sessions/${session.sessionId}/tracks/new`,
            {
              method: "POST",
              body: JSON.stringify(pubBody),
            },
          );
          if (!pubResp.sessionDescription) throw new Error("Calls publish did not return SDP");
          await pc.setRemoteDescription(pubResp.sessionDescription);
          const connected = await waitForLiveConnection(pc);
          if (cancelled) return;
          if (!connected) {
            pc.close();
            throw new Error("Live video connection did not finish connecting. Please try again.");
          }
          if (!userId || !username) return;

          const audioName = audioTracks.length > 0 ? `${userId}-audio` : null;
          const videoName = videoTracks.length > 0 ? `${userId}-video` : null;
          await supabase.from("stream_cohost_tracks").upsert(
            {
              stream_id: streamId,
              user_id: userId,
              username,
              avatar_url: avatarUrl,
              session_id: session.sessionId,
              audio_track_name: audioName,
              video_track_name: videoName,
              is_audio_enabled: audioTracks.length > 0,
              is_video_enabled: videoTracks.length > 0,
            },
            { onConflict: "stream_id,user_id" },
          );
        }
        // Viewer-mode session is created empty; pullRemote() in next effect adds recvonly tracks
        // and triggers the first SDP exchange via requiresImmediateRenegotiation.

        if (!cancelled) setReady(true);
      } catch (e: unknown) {
        console.error("[cf-calls] setup failed", e);
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
      if (dropTimer) clearTimeout(dropTimer);
      try {
        pcRef.current?.close();
      } catch {
        void 0;
      }
      pcRef.current = null;
      setLocalStream((s) => {
        if (s && s !== preStream) s.getTracks().forEach((t) => t.stop());
        return null;
      });
      syncCameraCapabilities(null);
      if (streamId && userId && !viewerMode) {
        supabase
          .from("stream_cohost_tracks")
          .delete()
          .eq("stream_id", streamId)
          .eq("user_id", userId);
      }
      sessionIdRef.current = null;
      sessionCreatedAtRef.current = 0;
      pulledSessions.clear();
      remoteStreamsByUser.clear();
      negotiationRef.current = Promise.resolve();
      setRemotes({});
      setReady(false);
    };
  }, [
    enabled,
    streamId,
    userId,
    username,
    avatarUrl,
    viewerMode,
    preStream,
    refreshEmptySession,
    syncCameraCapabilities,
    sessionGen,
  ]);

  // ─── Discover peers and pull their tracks ───────────────────────────────
  useEffect(() => {
    if (!enabled || !streamId || !ready || publishOnly) return;
    let cancelled = false;

    async function pullRemote(row: CohostTrackRow) {
      if (cancelled) return;
      if (row.user_id === userId) return;
      const pc = pcRef.current;
      if (!pc || (!viewerMode && !sessionIdRef.current)) return;
      const routedPc = pc as PeerConnectionWithRouteMap;
      // Publishers must reach "connected" before pulling (otherwise CF 410s
      // on a dead session). Viewer-mode peers have no transceivers yet and
      // do their FIRST SDP exchange inside this very call via
      // requiresImmediateRenegotiation — so we MUST NOT block on connected
      // for viewer mode, or the PC stays at "new" forever.
      if (!viewerMode && pc.connectionState !== "connected") {
        const ok = await new Promise<boolean>((resolve) => {
          const h = () => {
            if (pc.connectionState === "connected") {
              pc.removeEventListener("connectionstatechange", h);
              resolve(true);
            } else if (
              pc.connectionState === "failed" ||
              pc.connectionState === "closed" ||
              pc.connectionState === "disconnected"
            ) {
              pc.removeEventListener("connectionstatechange", h);
              resolve(false);
            }
          };
          pc.addEventListener("connectionstatechange", h);
          setTimeout(() => {
            pc.removeEventListener("connectionstatechange", h);
            resolve(pc.connectionState === "connected");
          }, 8000);
        });
        if (cancelled || !ok) return;
      }
      if (pulledRef.current.has(row.session_id)) return;
      pulledRef.current.add(row.session_id);

      try {
        const wantTracks = [
          row.audio_track_name && {
            location: "remote",
            sessionId: row.session_id,
            trackName: row.audio_track_name,
          },
          row.video_track_name && {
            location: "remote",
            sessionId: row.session_id,
            trackName: row.video_track_name,
          },
        ].filter(Boolean);
        if (wantTracks.length === 0) return;

        const ms = new MediaStream();
        remoteStreamsByUserRef.current.set(row.user_id, ms);

        const negotiation = negotiationRef.current
          .catch(() => {})
          .then(async () => {
            if (cancelled || pcRef.current !== pc) return;
            if (pc.connectionState === "closed" || pc.connectionState === "failed") {
              throw new Error("Calls session is no longer usable");
            }
            const stable = await waitForSignalingStable(pc);
            if (!stable || cancelled || pcRef.current !== pc) return;

            const activeSession = viewerMode ? await refreshEmptySession(pc) : sessionIdRef.current;
            if (!activeSession || cancelled || pcRef.current !== pc) return;

            const resp = await sfu<CallsTracksResponse>(
              `/sessions/${activeSession}/tracks/new`,
              {
                method: "POST",
                body: JSON.stringify({ tracks: wantTracks }),
              },
              viewerMode ? "optional" : "required",
            );

            // Map mids returned by Cloudflare to this user so ontrack can route
            routedPc.__midToUser = routedPc.__midToUser || {};
            for (const t of resp.tracks || []) {
              if (t.mid != null) routedPc.__midToUser[t.mid] = row.user_id;
            }

            if (resp.sessionDescription) {
              await pc.setRemoteDescription(resp.sessionDescription);
            }

            if (resp.requiresImmediateRenegotiation && resp.sessionDescription) {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await sfu(
                `/sessions/${activeSession}/renegotiate`,
                {
                  method: "PUT",
                  body: JSON.stringify({
                    sessionDescription: { type: answer.type, sdp: answer.sdp },
                  }),
                },
                viewerMode ? "optional" : "required",
              );
            }
          });
        negotiationRef.current = negotiation.catch(() => {});
        await negotiation;

        if (!cancelled) {
          setRemotes((prev) => ({
            ...prev,
            [row.user_id]: {
              userId: row.user_id,
              username: row.username,
              avatarUrl: row.avatar_url,
              stream: ms,
              audioEnabled: row.is_audio_enabled,
              videoEnabled: row.is_video_enabled,
            },
          }));
        }
      } catch (e: unknown) {
        console.error("[cf-calls] pull failed", e);
        pulledRef.current.delete(row.session_id);
        // 410 = our CF session was GC'd (common in viewer mode where we
        // never did an SDP exchange because no cohorts had joined yet).
        // Bump sessionGen so the setup effect tears down the dead PC and
        // creates a fresh session — then the next pullRemote will succeed.
        if (isRecoverableCallsSessionError(e)) {
          if (!cancelled) setSessionGen((n) => n + 1);
        }
      }
    }

    async function load() {
      const { data } = await supabase
        .from("stream_cohost_tracks")
        .select("*")
        .eq("stream_id", streamId!);
      for (const row of (data || []) as CohostTrackRow[]) await pullRemote(row);
    }
    load();

    const ch = supabase
      .channel(`cohost-tracks-${streamId}-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "stream_cohost_tracks",
          filter: `stream_id=eq.${streamId}`,
        },
        (p) => pullRemote(p.new as CohostTrackRow),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "stream_cohost_tracks",
          filter: `stream_id=eq.${streamId}`,
        },
        (p) => {
          const row = p.new as CohostTrackRow;
          const old = p.old as CohostTrackRow | undefined;
          if (old?.session_id && old.session_id !== row.session_id) {
            pulledRef.current.delete(old.session_id);
            remoteStreamsByUserRef.current.delete(row.user_id);
            setRemotes((prev) => {
              const n = { ...prev };
              delete n[row.user_id];
              return n;
            });
            void pullRemote(row);
            return;
          }
          setRemotes((prev) =>
            prev[row.user_id]
              ? {
                  ...prev,
                  [row.user_id]: {
                    ...prev[row.user_id],
                    audioEnabled: row.is_audio_enabled,
                    videoEnabled: row.is_video_enabled,
                  },
                }
              : (void pullRemote(row), prev),
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "stream_cohost_tracks",
          filter: `stream_id=eq.${streamId}`,
        },
        (p) => {
          const row = p.old as CohostTrackRow;
          setRemotes((prev) => {
            const n = { ...prev };
            delete n[row.user_id];
            return n;
          });
          remoteStreamsByUserRef.current.delete(row.user_id);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
  }, [
    enabled,
    streamId,
    userId,
    ready,
    viewerMode,
    publishOnly,
    waitForSignalingStable,
    refreshEmptySession,
  ]);

  // ─── Toggle local mic/cam ──────────────────────────────────────────────
  const toggleAudio = useCallback(async () => {
    if (!localStream || !streamId || !userId) return;
    const t = localStream.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    await supabase
      .from("stream_cohost_tracks")
      .update({ is_audio_enabled: t.enabled })
      .eq("stream_id", streamId)
      .eq("user_id", userId);
  }, [localStream, streamId, userId]);

  const toggleVideo = useCallback(async () => {
    if (!localStream || !streamId || !userId) return;
    const t = localStream.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    await supabase
      .from("stream_cohost_tracks")
      .update({ is_video_enabled: t.enabled })
      .eq("stream_id", streamId)
      .eq("user_id", userId);
  }, [localStream, streamId, userId]);

  const switchCamera = useCallback(
    async (deviceId?: string, facingMode: "user" | "environment" = "environment") => {
      if (!localStream || !streamId || !userId) return false;
      try {
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
            : { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
        });
        const nextTrack = next.getVideoTracks()[0];
        if (!nextTrack) return false;
        const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
        if (sender) await sender.replaceTrack(nextTrack);
        const oldVideoTracks = localStream.getVideoTracks();
        oldVideoTracks.forEach((track) => {
          localStream.removeTrack(track);
          track.stop();
        });
        localStream.addTrack(nextTrack);
        const refreshedLocal = new MediaStream(localStream.getTracks());
        setLocalStream(refreshedLocal);
        syncCameraCapabilities(refreshedLocal);
        await supabase
          .from("stream_cohost_tracks")
          .update({ is_video_enabled: true })
          .eq("stream_id", streamId)
          .eq("user_id", userId);
        await refreshCameraDevices();
        return true;
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [localStream, streamId, userId, refreshCameraDevices, syncCameraCapabilities],
  );

  const flipCamera = useCallback(async () => {
    const track = localStream?.getVideoTracks()[0];
    const settings: any = track?.getSettings?.() || {};
    const current = settings.facingMode === "user" ? "user" : "environment";
    const next = current === "user" ? "environment" : "user";
    return switchCamera(undefined, next);
  }, [localStream, switchCamera]);

  const setCameraZoom = useCallback(
    async (zoom: number) => {
      const track = localStream?.getVideoTracks()[0];
      if (!track || !cameraZoomRange) return false;
      const next = Math.max(cameraZoomRange.min, Math.min(cameraZoomRange.max, zoom));
      try {
        await track.applyConstraints({ advanced: [{ zoom: next }] } as any);
        setCameraZoomState(next);
        return true;
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [localStream, cameraZoomRange],
  );

  return {
    localStream,
    remotes: Object.values(remotes),
    ready,
    error,
    connectionState,
    cameraDevices,
    cameraZoom,
    cameraZoomRange,
    refreshCameraDevices,
    switchCamera,
    flipCamera,
    setCameraZoom,
    toggleAudio,
    toggleVideo,
  };
}
