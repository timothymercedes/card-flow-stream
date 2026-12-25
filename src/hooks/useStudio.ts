import { useCallback, useEffect, useRef, useState } from "react";
import { createFramePacer, readSendSample, sendLines, summarizeSend, type SendSample } from "@/lib/liveStats";
import { waitForLiveConnection } from '@/lib/liveConnection';
import { exchangeWhipOffer } from '@/lib/whipTransport';
import { cameraHelpText, cameraProblem, type CameraProblemContext } from '@/lib/liveCameraManager';
import { cameraFailureDetail, micHelpText, micProblem, openCameraWithOptionalMic } from '@/lib/cameraOpen';
import { EXTRA_CAMERA_SIZES, cameraRequestKey, canAddCamera, defaultTileLayout, hasLiveVideoTrack, matchesCameraDevice, nextFreeCamera, shouldReleaseReplacedStream , disconnectedCameraFor, fitRect, hardwareIdOf, shouldRestartStalledCamera, BROADCAST_BLIP_GRACE_MS } from '@/lib/studioSources';
import { presetRects } from '@/lib/liveCameraView';

/**
 * Browser-native streaming studio.
 *
 * Manages a list of media sources (multiple cameras, screen shares),
 * composites them onto a canvas with selectable scenes/layouts, and
 * publishes the result via WHIP to Cloudflare Stream.
 *
 * Think: a tiny in-browser OBS. No external software required.
 */

/** True only when the browser states that this site may already use the camera; unknown counts as no. */
async function cameraAlreadyAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: "camera" as PermissionName });
    return status?.state === "granted";
  } catch { return false; }
}

const CANVAS_W = 1280;
const CANVAS_H = 720;
const FPS = 30;
const CAMERA_RELEASE_RETRY_DELAYS_MS = [300, 900, 1800];

export type StudioScene = "solo" | "split" | "grid" | "freeform";

export type CameraSettings = {
  width?: number;
  height?: number;
  frameRate?: number;
  aspectRatio?: number; // 16/9, 4/3, undefined = auto
  zoom?: number;
  focusMode?: "continuous" | "manual";
  focusDistance?: number;
  brightness?: number; // 0..2 (1 = no change)
  contrast?: number;
  saturation?: number;
  sharpness?: number; // mapped to extra contrast
};

export type StudioSource = {
  id: string;
  kind: "camera" | "screen" | "phone";
  label: string;
  stream: MediaStream;
  ownsStream?: boolean;
  deviceId?: string;
  groupId?: string;
  visible: boolean;
  muted: boolean; // mic muted (camera mics only)
  locked: boolean;
  fit: "cover" | "contain";
  settings?: CameraSettings;
};


type ExternalStreamMetadata = {
  deviceId?: string;
  groupId?: string;
  ownsStream?: boolean;
  stableKey?: string;
};

// Normalised 0..1 freeform layout (x,y top-left; w,h size; z stack order)
export type FreeformLayout = { x: number; y: number; w: number; h: number; z: number };

export type ScenePreset = {
  id: string;
  name: string;
  layouts: Record<string, FreeformLayout>;
  // map of source-id => label so presets can be reapplied to renamed sources
  labels: Record<string, string>;
  scene: StudioScene;
};

function isCameraStartupError(e: any) {
  const name = e?.name || "";
  const message = String(e?.message || "");
  return (
    name === "NotReadableError" ||
    name === "AbortError" ||
    /could not start video|allocate video|already in use|in use by another application|hardware error/i.test(
      message,
    )
  );
}

function detachVideoElement(video: HTMLVideoElement) {
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isMissingDeviceError(e: any) {
  return e?.name === "OverconstrainedError" || e?.name === "NotFoundError";
}

function cameraErrorMessage(e: any, context: CameraProblemContext = {}) {
  const embedded = typeof window !== "undefined" && window.self !== window.top;
  const problem = cameraProblem(e, { embedded, ...context });
  return problem === "unknown" && e?.message ? String(e.message) : cameraHelpText(problem);
}

// ─── Camera settings persistence + track constraints ───────────────────
const CAM_PREFS_KEY = "studio:cam-prefs:v1";

type PersistedCameraEntry = {
  fit?: "cover" | "contain";
  settings?: CameraSettings;
};

function readCamPrefs(): Record<string, PersistedCameraEntry> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(window.localStorage.getItem(CAM_PREFS_KEY) || "{}"); } catch { return {}; }
}
function writeCamPrefs(prefs: Record<string, PersistedCameraEntry>) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(CAM_PREFS_KEY, JSON.stringify(prefs)); } catch {}
}
function loadPersistedCameraSettings(deviceId?: string): PersistedCameraEntry | undefined {
  if (!deviceId) return undefined;
  return readCamPrefs()[deviceId];
}
function persistCameraSettings(deviceId: string | undefined, entry: PersistedCameraEntry) {
  if (!deviceId) return;
  const prefs = readCamPrefs();
  prefs[deviceId] = { ...prefs[deviceId], ...entry };
  writeCamPrefs(prefs);
}

export async function applyTrackConstraints(track: MediaStreamTrack, s: CameraSettings) {
  const caps: any = typeof track.getCapabilities === "function" ? track.getCapabilities() : {};
  const advanced: any[] = [];
  const constraints: any = {};
  if (s.width) constraints.width = { ideal: s.width };
  if (s.height) constraints.height = { ideal: s.height };
  if (s.frameRate) constraints.frameRate = { ideal: s.frameRate };
  if (s.aspectRatio) constraints.aspectRatio = { ideal: s.aspectRatio };
  if (typeof s.zoom === "number" && caps.zoom) advanced.push({ zoom: s.zoom });
  if (s.focusMode && caps.focusMode?.includes?.(s.focusMode)) advanced.push({ focusMode: s.focusMode });
  if (typeof s.focusDistance === "number" && caps.focusDistance) advanced.push({ focusDistance: s.focusDistance });
  if (advanced.length) constraints.advanced = advanced;
  if (Object.keys(constraints).length === 0) return;
  await track.applyConstraints(constraints);
}

export function getCameraCapabilities(track: MediaStreamTrack): any {
  try { return typeof track.getCapabilities === "function" ? track.getCapabilities() : {}; } catch { return {}; }
}

export function buildCameraFilter(s?: CameraSettings): string {
  if (!s) return "none";
  const parts: string[] = [];
  if (typeof s.brightness === "number" && s.brightness !== 1) parts.push(`brightness(${s.brightness})`);
  if (typeof s.contrast === "number" && s.contrast !== 1) parts.push(`contrast(${s.contrast})`);
  if (typeof s.saturation === "number" && s.saturation !== 1) parts.push(`saturate(${s.saturation})`);
  if (typeof s.sharpness === "number" && s.sharpness !== 1) parts.push(`contrast(${1 + (s.sharpness - 1) * 0.3})`);
  return parts.length ? parts.join(" ") : "none";
}


// The camera is opened even when the microphone cannot be: a missing, blocked or busy microphone is returned as
// micError instead of failing the whole request (which used to be reported as a camera problem).
function openCameraStream(
  video: MediaTrackConstraints,
  withAudio: boolean,
  micDeviceId?: string | null,
) {
  const audio: MediaTrackConstraints | false = withAudio
    ? {
        echoCancellation: true,
        noiseSuppression: true,
        ...(micDeviceId ? { deviceId: { exact: micDeviceId } as any } : {}),
      }
    : false;
  return openCameraWithOptionalMic((constraints) => navigator.mediaDevices.getUserMedia(constraints), video, audio);
}

export function useStudio(opts: {
  whipUrl: string | null;
  autoPublish: boolean;
  storageKey?: string;
}) {
  const { whipUrl, autoPublish, storageKey } = opts;

  const [sources, setSources] = useState<StudioSource[]>([]);
  const [scene, setScene] = useState<StudioScene>("freeform");
  const [activeId, setActiveId] = useState<string | null>(null); // featured source for solo/grid
  const [publishing, setPublishing] = useState(false);
  const [publishState, setPublishState] = useState<StudioPublishState>("idle");
  const [cameraPaused, setCameraPausedState] = useState(false);
  const cameraPausedRef = useRef(false);
  const [lostSourceIds, setLostSourceIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Why there is no sound although the camera is on. Kept apart from camera errors so starting another camera never wipes it.
  const [micNote, setMicNote] = useState<string | null>(null);
  // The browser's own answer for the last camera that would not open (error, permission, devices offered).
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const noteCameraFailure = useCallback((e: unknown) => {
    setErrorDetail(null);
    void cameraFailureDetail(e, { permissions: navigator.permissions as never, mediaDevices: navigator.mediaDevices }).then(setErrorDetail, () => {});
  }, []);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [micDeviceId, setMicDeviceIdState] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try { return window.localStorage.getItem("pb:studio:micDeviceId") || null; } catch { return null; }
  });
  const micDeviceIdRef = useRef<string | null>(micDeviceId);
  useEffect(() => { micDeviceIdRef.current = micDeviceId; }, [micDeviceId]);
  const [layouts, setLayouts] = useState<Record<string, FreeformLayout>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  /** The last picture each camera delivered, shown while that camera has no frame, so one camera reconnecting never
   *  puts a black window on air or disturbs the others. */
  const heldFramesRef = useRef<Map<string, { canvas: HTMLCanvasElement; at: number }>>(new Map());
  const playRetryRef = useRef<Map<string, number>>(new Map());
  const openingCameraKeysRef = useRef<Set<string>>(new Set());
  const rafRef = useRef<number | null>(null);
  const sourcesRef = useRef(sources);
  const cameraDevicesRef = useRef(cameraDevices);
  const sceneRef = useRef(scene);
  const activeIdRef = useRef(activeId);
  const layoutsRef = useRef(layouts);
  const expandedIdRef = useRef(expandedId);
  useEffect(() => {
    sourcesRef.current = sources;
  }, [sources]);
  useEffect(() => {
    if (!sources.some((s) => s.kind === "camera" && !s.visible)) return;
    setSources((prev) => {
      const next = prev.map((s) => (s.kind === "camera" ? { ...s, visible: true } : s));
      sourcesRef.current = next;
      return next;
    });
  }, [sources]);
  useEffect(() => {
    cameraDevicesRef.current = cameraDevices;
  }, [cameraDevices]);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  useEffect(() => {
    layoutsRef.current = layouts;
  }, [layouts]);
  useEffect(() => {
    expandedIdRef.current = expandedId;
  }, [expandedId]);

  // ─── Device enumeration ─────────────────────────────────────────────────
  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const all = await navigator.mediaDevices.enumerateDevices();
      const cameras = all.filter((d) => d.kind === "videoinput");
      const mics = all.filter((d) => d.kind === "audioinput");
      cameraDevicesRef.current = cameras;
      setCameraDevices(cameras);
      setAudioDevices(mics);
      return cameras;
    } catch {
      return [];
    }
  }, []);

  const requestCameraPermission = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser doesn't support camera access. Try Chrome, Edge, Safari, or Firefox.");
      return [];
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setError("Camera access requires HTTPS. Open the app via the secure URL.");
      return [];
    }
    try {
      if (sourcesRef.current.some((s) => s.kind === "camera" && hasLiveVideoTrack(s.stream))) {
        return await refreshDevices();
      }
      // When the browser already allows the camera, listing the cameras needs no test opening: opening and closing
      // a camera just to ask costs its whole start-up time and can leave it busy for the real opening that follows.
      if (await cameraAlreadyAllowed()) {
        const known = await refreshDevices();
        if (known.some((d) => d.deviceId)) return known;
      }
      const permissionProbe = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      permissionProbe.getTracks().forEach((track) => track.stop());
      return await refreshDevices();
    } catch (e: any) {
      setError(cameraErrorMessage(e, { requestedDevice: false }));
      noteCameraFailure(e);
      return [];
    }
  }, [refreshDevices, noteCameraFailure]);

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refreshDevices);
  }, [refreshDevices]);

  // ─── Default freeform layout for a new source ──────────────────────────
  // The first picture fills the frame viewers receive; later ones are small corner windows (studioSources.ts).
  const makeDefaultLayout = useCallback((index: number): FreeformLayout => defaultTileLayout(index), []);

  useEffect(() => {
    const missing = sources.filter((s) => !layouts[s.id]);
    if (missing.length === 0) return;
    setLayouts((prev) => {
      const next = { ...prev };
      const startIndex = Object.keys(next).length;
      missing.forEach((s, i) => {
        next[s.id] = makeDefaultLayout(startIndex + i);
      });
      layoutsRef.current = next;
      return next;
    });
  }, [sources, layouts, makeDefaultLayout]);

  // ─── Add / remove sources ───────────────────────────────────────────────
  const reconnectRef = useRef<((id: string) => Promise<boolean>) | null>(null);
  const cameraStartMsRef = useRef<number | null>(null);
  const addCamera = useCallback(
    async (deviceId?: string) => {
      let requestKey: string | null = null;
      const cameraAskedAt = performance.now();
      try {
        setError(null);
        setErrorDetail(null);
        // A camera that lost its picture stays listed with its name, position and settings until the seller removes
        // it. Adding its device again reconnects that same camera; adding another device never removes it.
        const lostCamera = disconnectedCameraFor(sourcesRef.current, deviceId);
        if (lostCamera) {
          const ok = await reconnectRef.current?.(lostCamera.id);
          if (ok) setActiveId(lostCamera.id);
          return ok ? lostCamera.id : null;
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "This browser doesn't support camera access. Try Chrome, Edge, Safari, or Firefox.",
          );
        }
        if (typeof window !== "undefined" && window.isSecureContext === false) {
          throw new Error("Camera access requires HTTPS. Open the app via the secure URL.");
        }
        let devices = cameraDevicesRef.current;
        // "Add camera" without a chosen device never reopens a camera that is already in the show: opening one
        // device twice restarts it on many systems and blanks the picture already on air. The first free camera
        // of this device is opened instead.
        if (!deviceId && sourcesRef.current.some((s) => s.kind === "camera")) {
          // The list is read again every time: a camera plugged in a moment ago is not in the earlier list.
          const fresh = await refreshDevices();
          if (fresh.length > 0) devices = fresh;
          const free = nextFreeCamera(sourcesRef.current, devices);
          if (!free) {
            const offered = devices.filter((d) => d.deviceId).length;
            const inShow = sourcesRef.current.filter((s) => s.kind === "camera").length;
            setError(offered === 0
              ? "Your browser is not listing any camera right now. Check that the camera is plugged in and allowed for this browser, then tap Add camera again. Your other cameras keep running."
              : `Your browser lists ${offered} camera${offered === 1 ? "" : "s"} on this device and ${inShow === 1 ? "it is" : "all are"} already in your show. Plug in another camera (or close the program that is holding it), then tap Add camera again. Your other cameras keep running.`);
            setErrorDetail(`cameras listed: ${devices.map((d) => d.label || "unnamed").join(", ") || "none"}`);
            return null;
          }
          deviceId = free.deviceId;
        }
        const existingCamera = sourcesRef.current.find((s) =>
          matchesCameraDevice(s, devices, deviceId),
        );
        if (existingCamera) {
          setSources((prev) => {
            const next = prev.map((s) =>
              s.id === existingCamera.id ? { ...s, visible: true } : s,
            );
            sourcesRef.current = next;
            return next;
          });
          setLayouts((prev) =>
            prev[existingCamera.id]
              ? prev
              : { ...prev, [existingCamera.id]: makeDefaultLayout(Object.keys(prev).length) },
          );
          setActiveId(existingCamera.id);
          setError(null);
          return existingCamera.id;
        }
        const cameraCount = sourcesRef.current.filter(
          (s) => s.kind === "camera" && hasLiveVideoTrack(s.stream),
        ).length;
        if (!canAddCamera(sourcesRef.current)) {
          setError("You can use up to 3 cameras at once. Remove one before adding another.");
          return null;
        }
        requestKey = cameraRequestKey(deviceId);
        if (openingCameraKeysRef.current.has(requestKey)) {
          setError(null);
          return (
            sourcesRef.current.find((s) => s.kind === "camera" && hasLiveVideoTrack(s.stream))
              ?.id ?? null
          );
        }
        openingCameraKeysRef.current.add(requestKey);
        // Ask any other camera holders in this page (legacy previews, scanner,
        // etc.) to release their tracks first, then give the OS a moment to
        // free the device before we open it. This avoids NotReadableError when
        // the user switches into the studio while the legacy preview is still
        // holding the camera.
        try {
          window.dispatchEvent(new CustomEvent("pb:release-cameras", { detail: { deviceId } }));
        } catch {
          /* ignore */
        }
        await wait(250);
        const baseVideoConstraints: MediaTrackConstraints = {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        };
        const exactVideoConstraints: MediaTrackConstraints | null = deviceId
          ? { ...baseVideoConstraints, deviceId: { exact: deviceId } }
          : null;
        const preferredVideoConstraints: MediaTrackConstraints = deviceId
          ? exactVideoConstraints!
          : baseVideoConstraints;
        let opened: Awaited<ReturnType<typeof openCameraStream>> | null = null;
        let lastError: any = null;
        // Set once "any camera" was asked for: a failure after that is about the device, not one chosen camera.
        let triedAnyCamera = !deviceId;
        const firstCamera = cameraCount === 0;
        const tryOpen = (video: MediaTrackConstraints) => openCameraStream(video, firstCamera, micDeviceIdRef.current);
        for (let attempt = 0; attempt <= CAMERA_RELEASE_RETRY_DELAYS_MS.length && !opened; attempt += 1) {
          try {
            try {
              opened = await tryOpen(preferredVideoConstraints);
            } catch (e: any) {
              // The saved or picked camera is gone or will not start: the first camera of a show falls back to
              // whichever camera this device offers, so a stale saved camera never leaves the show without a picture.
              if (deviceId && firstCamera && (isCameraStartupError(e) || isMissingDeviceError(e))) { triedAnyCamera = true; opened = await tryOpen(baseVideoConstraints); }
              else throw e;
            }
          } catch (e: any) {
            lastError = e;
            if (!isCameraStartupError(e) || attempt === CAMERA_RELEASE_RETRY_DELAYS_MS.length) break;
            await wait(CAMERA_RELEASE_RETRY_DELAYS_MS[attempt]);
          }
        }
        // The camera the browser picked by default will not start (for example a virtual camera whose program is
        // closed, or one held by another program): try the other cameras of this device before giving up.
        if (!opened && firstCamera && isCameraStartupError(lastError)) {
          const others = (await refreshDevices()).filter((d) => d.deviceId && d.deviceId !== deviceId);
          for (const other of others) {
            try { opened = await tryOpen({ ...baseVideoConstraints, deviceId: { exact: other.deviceId } }); break; }
            catch (e: any) { if (!isCameraStartupError(e) && !isMissingDeviceError(e)) { lastError = e; break; } }
          }
        }
        // Two or three cameras on one USB connection can exceed what it carries at full size. An extra camera that
        // will not start at 1280x720 is opened smaller instead of failing; the cameras already on air are untouched.
        if (!opened && !firstCamera && isCameraStartupError(lastError)) {
          for (const size of EXTRA_CAMERA_SIZES) {
            try {
              opened = await tryOpen({ width: { ideal: size.w }, height: { ideal: size.h }, frameRate: { ideal: size.fps }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) });
              break;
            } catch (e: any) { lastError = e; if (!isCameraStartupError(e)) break; }
          }
        }
        if (!opened) throw Object.assign(lastError ?? new Error("Could not access camera"), { pbAnyCamera: triedAnyCamera });
        const stream = opened.stream;
        cameraStartMsRef.current = Math.round(performance.now() - cameraAskedAt);
        if (firstCamera) setMicNote(opened.micError ? micHelpText(micProblem(opened.micError)) : null);
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings();
        const groupId = cameraDevicesRef.current.find(device => device.deviceId === (settings?.deviceId ?? deviceId))?.groupId || undefined;
        // Never the device's own name: this label is drawn into the picture buyers see and listed in their camera
        // choices. The seller can rename it (for example "Host Camera" or "Product Camera").
        const label = `Camera ${sourcesRef.current.filter((s) => s.kind === "camera").length + 1}`;
        const id = `cam-${crypto.randomUUID()}`;
        const persistedDeviceId = settings?.deviceId ?? deviceId;
        const restored = loadPersistedCameraSettings(persistedDeviceId);
        const src: StudioSource = {
          id,
          kind: "camera",
          label,
          stream,
          ownsStream: true,
          deviceId: persistedDeviceId,
          groupId,
          visible: true,
          muted: false,
          locked: false,
          fit: restored?.fit ?? "contain",
          settings: restored?.settings,
        };
        setSources((prev) => {
          const next = [...prev, src];
          sourcesRef.current = next;
          if (!activeIdRef.current) setActiveId(id);
          return next;
        });
        // Re-apply persisted track-level constraints async (zoom/focus/etc).
        if (restored?.settings && track) {
          void applyTrackConstraints(track, restored.settings).catch(() => {});
        }
        setLayouts((prev) => ({

          ...prev,
          [id]: makeDefaultLayout(Object.keys(prev).length),
        }));
        // Re-enumerate so device labels populate now that permission is granted.
        refreshDevices();
        return id;
      } catch (e: any) {
        setError(cameraErrorMessage(e, { requestedDevice: !!deviceId && e?.pbAnyCamera !== true }));
        noteCameraFailure(e);
        // Show what the device really offers now, so the list never keeps a camera that is gone.
        void refreshDevices();
        return null;
      } finally {
        if (requestKey) openingCameraKeysRef.current.delete(requestKey);
      }
    },
    [refreshDevices, makeDefaultLayout, noteCameraFailure],
  );

  const addScreen = useCallback(async () => {
    try {
      const stream = await (navigator.mediaDevices as any).getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
      });
      const id = `scr-${crypto.randomUUID()}`;
      const src: StudioSource = {
        id,
        kind: "screen",
        label: "Screen share",
        stream,
        ownsStream: true,
        visible: true,
        muted: false,
        locked: false,
        fit: "contain",
      };
      // Auto-cleanup if user stops sharing via browser UI
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        removeSource(id);
      });
      setSources((prev) => {
        const next = [...prev, src];
        sourcesRef.current = next;
        setActiveId(id);
        if (prev.length > 0) setScene("freeform");
        return next;
      });
      setLayouts((prev) => ({
        ...prev,
        [id]: makeDefaultLayout(Object.keys(prev).length),
      }));
      return id;
    } catch (e: any) {
      setError(e?.message || "Screen share canceled");
      return null;
    }
  }, [makeDefaultLayout]);

  /** Add a MediaStream acquired externally (e.g. phone over WebRTC or pre-live handoff). */
  const addExternalStream = useCallback(
    (
      stream: MediaStream,
      label: string,
      kind: "phone" | "camera" = "phone",
      metadata?: ExternalStreamMetadata,
    ) => {
      if (metadata?.stableKey) {
        const existing = sourcesRef.current.find((s) => s.deviceId === metadata.stableKey);
        if (existing) {
          const changedStream = existing.stream !== stream;
          setSources((prev) => {
            const next = prev.map((s) =>
              s.id === existing.id
                ? {
                    ...s,
                    label,
                    stream,
                    visible: true,
                    ownsStream: metadata.ownsStream ?? s.ownsStream,
                  }
                : s,
            );
            sourcesRef.current = next;
            return next;
          });
          const video = videoElsRef.current.get(existing.id);
          if (video && changedStream) {
            video.srcObject = stream;
            video.play().catch(() => {});
          }
          if (shouldReleaseReplacedStream(existing.stream, stream, existing.ownsStream !== false)) {
            existing.stream.getTracks().forEach(track => track.stop());
          }
          return existing.id;
        }
      }
      const id = `ext-${crypto.randomUUID()}`;
      const src: StudioSource = {
        id,
        kind,
        label,
        stream,
        ownsStream: metadata?.ownsStream ?? true,
        deviceId: metadata?.stableKey ?? metadata?.deviceId,
        groupId: metadata?.groupId,
        visible: true,
        muted: false,
        locked: false,
        // The whole picture is shown unless the host chooses Fill for this camera.
        fit: (kind === "camera" ? loadPersistedCameraSettings(metadata?.deviceId)?.fit : undefined) ?? "contain",
      };
      setSources((prev) => {
        const next = [...prev, src];
        sourcesRef.current = next;
        if (!activeIdRef.current) setActiveId(id);
        return next;
      });
      setLayouts((prev) => ({ ...prev, [id]: makeDefaultLayout(Object.keys(prev).length) }));
      return id;
    },
    [makeDefaultLayout],
  );

  const removeSource = useCallback((id: string) => {
    setSources((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target?.ownsStream !== false) target?.stream.getTracks().forEach((t) => t.stop());
      const video = videoElsRef.current.get(id);
      if (video) detachVideoElement(video);
      video?.remove();
      videoElsRef.current.delete(id);
      heldFramesRef.current.delete(id);
      playRetryRef.current.delete(id);
      const next = prev.filter((s) => s.id !== id);
      sourcesRef.current = next;
      if (activeIdRef.current === id) setActiveId(next[0]?.id ?? null);
      return next;
    });
    setLayouts((prev) => {
      const { [id]: _, ...rest } = prev;
      // The one picture left fills the frame again, so viewers are never left with a small window in a black picture.
      const left = Object.keys(rest);
      const only = left.length === 1 ? left[0] : undefined;
      return only !== undefined ? { [only]: defaultTileLayout(0) } : rest;
    });
    setExpandedId((cur) => (cur === id ? null : cur));
  }, []);

  const toggleVisible = useCallback((id: string) => {
    setSources((prev) => {
      const next = prev.map((s) => {
        if (s.id !== id) return s;
        if (s.kind === "camera") return { ...s, visible: true };
        return { ...s, visible: !s.visible };
      });
      sourcesRef.current = next;
      return next;
    });
  }, []);

  const toggleMute = useCallback((id: string) => {
    setSources((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const next = !s.muted;
        s.stream.getAudioTracks().forEach((t) => (t.enabled = !next));
        return { ...s, muted: next };
      }),
    );
  }, []);

  // ─── Freeform layout controls ──────────────────────────────────────────
  const [snapEnabled, setSnapEnabled] = useState(false);
  const snapRef = useRef(snapEnabled);
  useEffect(() => {
    snapRef.current = snapEnabled;
  }, [snapEnabled]);

  const setLayout = useCallback((id: string, patch: Partial<FreeformLayout>) => {
    setLayouts((prev) => {
      const cur = prev[id] ?? { x: 0, y: 0, w: 0.4, h: 0.4, z: 1 };
      // honor locked sources
      const src = sourcesRef.current.find((s) => s.id === id);
      if (src?.locked) return prev;
      const snap = snapRef.current ? (n: number) => Math.round(n * 20) / 20 : (n: number) => n;
      const nextW = clamp(snap(patch.w ?? cur.w), 0.1, 1);
      const nextH = clamp(snap(patch.h ?? cur.h), 0.1, 1);
      const next: FreeformLayout = {
        x: clamp(snap(patch.x ?? cur.x), 0, 1 - nextW),
        y: clamp(snap(patch.y ?? cur.y), 0, 1 - nextH),
        w: nextW,
        h: nextH,
        z: patch.z ?? cur.z,
      };
      return { ...prev, [id]: next };
    });
  }, []);

  const renameSource = useCallback((id: string, label: string) => {
    const trimmed = label.trim() || "Source";
    setSources((prev) => prev.map((s) => (s.id === id ? { ...s, label: trimmed } : s)));
  }, []);

  const toggleLock = useCallback((id: string) => {
    setSources((prev) => prev.map((s) => (s.id === id ? { ...s, locked: !s.locked } : s)));
  }, []);

  const setFit = useCallback((id: string, fit: "cover" | "contain") => {
    setSources((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, fit } : s));
      const target = next.find((s) => s.id === id);
      if (target?.kind === "camera") persistCameraSettings(target.deviceId, { fit });
      return next;
    });
  }, []);

  const updateCameraSettings = useCallback(
    async (id: string, patch: CameraSettings) => {
      let track: MediaStreamTrack | undefined;
      let merged: CameraSettings | undefined;
      let deviceId: string | undefined;
      setSources((prev) => {
        const next = prev.map((s) => {
          if (s.id !== id) return s;
          merged = { ...(s.settings ?? {}), ...patch };
          track = s.stream.getVideoTracks()[0];
          deviceId = s.deviceId;
          return { ...s, settings: merged };
        });
        sourcesRef.current = next;
        return next;
      });
      if (track && merged) {
        try { await applyTrackConstraints(track, patch); } catch (e) { console.warn("[studio] applyConstraints failed", e); }
      }
      if (deviceId && merged) persistCameraSettings(deviceId, { settings: merged });
    },
    [],
  );

  const getCameraTrackCapabilities = useCallback((id: string): any => {
    const s = sourcesRef.current.find((x) => x.id === id);
    const track = s?.stream.getVideoTracks()[0];
    return track ? getCameraCapabilities(track) : {};
  }, []);



  const bringToFront = useCallback((id: string) => {
    setLayouts((prev) => {
      const maxZ = Math.max(0, ...Object.values(prev).map((l) => l.z));
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, z: maxZ + 1 } };
    });
  }, []);

  const sendToBack = useCallback((id: string) => {
    setLayouts((prev) => {
      const minZ = Math.min(0, ...Object.values(prev).map((l) => l.z));
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, z: minZ - 1 } };
    });
  }, []);

  const expandSource = useCallback((id: string) => {
    setExpandedId((cur) => (cur === id ? null : id));
    setScene("freeform");
  }, []);

  const resetLayouts = useCallback(() => {
    setLayouts(() => {
      const next: Record<string, FreeformLayout> = {};
      sourcesRef.current.forEach((s, i) => {
        next[s.id] = makeDefaultLayout(i);
      });
      return next;
    });
    setExpandedId(null);
  }, [makeDefaultLayout]);

  // ─── Canvas render loop ─────────────────────────────────────────────────
  useEffect(() => {
    if (!canvasRef.current) {
      const c = document.createElement("canvas");
      c.width = CANVAS_W;
      c.height = CANVAS_H;
      canvasRef.current = c;
      setCanvasEl(c);
    } else {
      setCanvasEl(canvasRef.current);
    }
    // The picture sent to viewers is opaque, which lets the browser skip blending on every frame.
    const ctx = canvasRef.current.getContext("2d", { alpha: false });
    if (!ctx) return;

    function ensureVideo(s: StudioSource) {
      let v = videoElsRef.current.get(s.id);
      if (!v) {
        v = document.createElement("video");
        v.autoplay = true;
        v.muted = true;
        v.playsInline = true;
        v.srcObject = s.stream;
        v.play().catch(() => {});
        videoElsRef.current.set(s.id, v);
      } else if (v.srcObject !== s.stream) {
        // The camera was reconnected or replaced: its window follows the new picture without touching the others.
        v.srcObject = s.stream;
        v.play().catch(() => {});
      } else if (v.paused && hasLiveVideoTrack(s.stream)) {
        // A browser can pause a picture that is not on the page; start it again, at most once a second.
        const now = performance.now();
        if (now - (playRetryRef.current.get(s.id) ?? 0) > 1000) { playRetryRef.current.set(s.id, now); v.play().catch(() => {}); }
      }
      return v;
    }

    function holdFrame(id: string, v: HTMLVideoElement) {
      const now = performance.now();
      let held = heldFramesRef.current.get(id);
      if (held && now - held.at < 1000) return;
      const scale = Math.min(1, 640 / v.videoWidth);
      const w = Math.max(2, Math.round(v.videoWidth * scale)), h = Math.max(2, Math.round(v.videoHeight * scale));
      if (!held) { held = { canvas: document.createElement("canvas"), at: 0 }; heldFramesRef.current.set(id, held); }
      if (held.canvas.width !== w || held.canvas.height !== h) { held.canvas.width = w; held.canvas.height = h; }
      try { held.canvas.getContext("2d")?.drawImage(v, 0, 0, w, h); held.at = now; } catch { /* keep the previous one */ }
    }

    function drawTile(t: { source: StudioSource; x: number; y: number; w: number; h: number }) {
      const v = ensureVideo(t.source);
      const held = heldFramesRef.current.get(t.source.id);
      if (v.videoWidth > 0 && v.readyState >= 2) {
        drawFit(ctx!, v, t.x, t.y, t.w, t.h, t.source.fit, buildCameraFilter(t.source.settings));
        holdFrame(t.source.id, v);
      } else if (held && held.at > 0) {
        // No frame from this camera right now: its last picture stays instead of a black window.
        drawFit(ctx!, held.canvas, t.x, t.y, t.w, t.h, t.source.fit, "none");
      } else {
        ctx!.fillStyle = "#1a1a1a";
        ctx!.fillRect(t.x, t.y, t.w, t.h);
      }
      ctx!.fillStyle = "rgba(0,0,0,0.55)";
      const lw = ctx!.measureText(t.source.label).width + 16;
      ctx!.fillRect(t.x + 12, t.y + t.h - 32, lw, 22);
      ctx!.fillStyle = "#fff";
      ctx!.font = "bold 12px system-ui";
      ctx!.textAlign = "left";
      ctx!.fillText(t.source.label, t.x + 20, t.y + t.h - 16);
    }

    function draw() {
      if (!ctx) return;
      if (cameraPausedRef.current) { drawPausedCard(ctx); return; }
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      const visible = sourcesRef.current.filter((s) => s.visible);
      if (visible.length === 0) {
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        ctx.font = "bold 28px system-ui";
        ctx.textAlign = "center";
        ctx.fillText("Add a camera to start", CANVAS_W / 2, CANVAS_H / 2);
        return;
      }

      // Expanded source overrides everything.
      const exp = expandedIdRef.current
        ? visible.find((s) => s.id === expandedIdRef.current)
        : null;
      if (exp) {
        drawTile({ source: exp, x: 0, y: 0, w: CANVAS_W, h: CANVAS_H });
        return;
      }

      if (sceneRef.current === "freeform") {
        const ordered = [...visible].sort((a, b) => {
          const za = layoutsRef.current[a.id]?.z ?? 0;
          const zb = layoutsRef.current[b.id]?.z ?? 0;
          return za - zb;
        });
        ordered.forEach((s) => {
          const l = layoutsRef.current[s.id];
          if (!l) return;
          drawTile({
            source: s,
            x: l.x * CANVAS_W,
            y: l.y * CANVAS_H,
            w: l.w * CANVAS_W,
            h: l.h * CANVAS_H,
          });
        });
        return;
      }

      const featured = visible.find((s) => s.id === activeIdRef.current) ?? visible[0];
      const others = visible.filter((s) => s.id !== featured.id);
      const tiles = layoutTiles(sceneRef.current, featured, others);
      tiles.forEach(drawTile);
    }

    // Browsers stop animation frames when the tab is hidden, the phone locks or another app comes forward,
    // which froze the picture viewers received. While hidden, a background timer keeps drawing at a lower rate.
    // A 120 or 144 Hz screen asks for four or five times more frames than the broadcast carries; drawing only the
    // frames that are sent leaves the processor for the cameras and the encoder.
    const pace = createFramePacer(FPS);
    function frame(now: number) {
      if (pace(now)) draw();
      rafRef.current = document.hidden ? null : requestAnimationFrame(frame);
    }
    let worker: Worker | null = null;
    let fallback: ReturnType<typeof setInterval> | null = null;
    try {
      worker = new Worker(URL.createObjectURL(new Blob(["setInterval(function(){postMessage(0)},100)"], { type: "text/javascript" })));
      worker.onmessage = () => { if (document.hidden) draw(); };
    } catch {
      fallback = setInterval(() => { if (document.hidden) draw(); }, 250);
    }
    const onVisibility = () => { if (!document.hidden && rafRef.current === null) rafRef.current = requestAnimationFrame(frame); };
    document.addEventListener("visibilitychange", onVisibility);
    rafRef.current = requestAnimationFrame(frame);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      worker?.terminate();
      if (fallback) clearInterval(fallback);
    };
  }, []);


  // ─── WHIP publish ───────────────────────────────────────────────────────
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const sendSampleRef = useRef<SendSample | null>(null);
  const connectMsRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);
  const whipResRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const checkAudioRef = useRef<() => void>(() => {});
  const rewireAudioRef = useRef<(id: string) => void>(() => {});
  const micRepairRef = useRef(false);
  const [audioIssue, setAudioIssue] = useState<null | "suspended" | "no_microphone">(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const audioNodesRef = useRef<Map<string, MediaStreamAudioSourceNode>>(new Map());
  // Mobile-resilience bookkeeping: auto-reconnect across network flaps
  // (cell ↔ wifi handoff, lock screen, background) instead of ending the
  // broadcast the first time the WHIP peer connection drops.
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<any>(null);
  const intentionalStopRef = useRef(false);
  // Whether this page's broadcast has reached the video service at least once: "lost" and "never connected" are
  // different problems and are worded differently.
  const everConnectedRef = useRef(false);
  const [everConnected, setEverConnected] = useState(false);
  // A pause/end turns autoPublish off; a later resume must be able to publish again.
  useEffect(() => { if (!autoPublish) intentionalStopRef.current = false; }, [autoPublish]);

  const releaseWakeLock = useCallback(() => {
    try { wakeLockRef.current?.release?.(); } catch {/* ignore */}
    wakeLockRef.current = null;
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (wakeLockRef.current) return;
    try {
      const wl: any = (navigator as any).wakeLock;
      if (wl?.request) {
        wakeLockRef.current = await wl.request("screen");
        wakeLockRef.current?.addEventListener?.("release", () => {
          wakeLockRef.current = null;
        });
      }
    } catch {/* unsupported / denied — silent */}
  }, []);

  const teardownPc = useCallback(() => {
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;
    const res = whipResRef.current;
    if (res) {
      try { fetch(res, { method: "DELETE" }).catch(() => {}); } catch {}
    }
    whipResRef.current = null;
    try { audioCtxRef.current?.close(); } catch {}
    audioCtxRef.current = null;
    audioDestRef.current = null;
    analyserRef.current = null;
    audioNodesRef.current.clear();
  }, []);

  const startPublish = useCallback(async () => {
    if (!whipUrl || !canvasRef.current || pcRef.current) return;
    intentionalStopRef.current = false;
    const publishStartedAt = performance.now();
    try {
      const audioCtx = new AudioContext({ latencyHint: "interactive" });
      audioCtxRef.current = audioCtx;
      const dest = audioCtx.createMediaStreamDestination();
      audioDestRef.current = dest;
      // The sound mixer starts paused when the browser saw no tap yet (always on iPhone, sometimes after a
      // reconnect). A paused mixer sends silence, so viewers see the host and hear nothing: start it here, and the
      // health check below keeps trying and tells the host while it is paused.
      if (audioCtx.state !== "running") void audioCtx.resume().catch(() => {});
      audioCtx.onstatechange = () => { if (audioCtxRef.current === audioCtx) checkAudioRef.current(); };
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyserRef.current = analyser;

      // Connect non-muted audio tracks
      sourcesRef.current.forEach((s) => {
        if (s.muted) return;
        const at = s.stream.getAudioTracks();
        if (at.length === 0) return;
        try {
          const node = audioCtx.createMediaStreamSource(new MediaStream(at));
          node.connect(dest);
          node.connect(analyser);
          audioNodesRef.current.set(s.id, node);
        } catch {}
      });

      const videoStream = canvasRef.current.captureStream(FPS);
      const composite = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
        bundlePolicy: "max-bundle",
      });
      pcRef.current = pc;
      composite.getTracks().forEach((t) => {
        const transceiver = pc.addTransceiver(t, { direction: "sendonly" });
        if (t.kind !== "video") return;
        // A phone or home connection that cannot carry the full picture must lower quality, not fall behind:
        // a capped rate and "keep the frame rate" stop delay from building up between the host and the bids.
        try { t.contentHint = "motion"; } catch { /* not supported */ }
        try {
          const params = transceiver.sender.getParameters();
          params.degradationPreference = "maintain-framerate";
          if (params.encodings?.[0]) params.encodings[0].maxBitrate = 2_500_000;
          void transceiver.sender.setParameters(params).catch(() => {});
        } catch { /* the browser's defaults apply */ }
      });

      // Auto-reconnect on transport failure (mobile network flap, sleep, etc).
      // A short interruption usually heals by itself within a few seconds. Rebuilding the broadcast at once made
      // every viewer reconnect for something that would have passed; the connection is rebuilt only when it has
      // really failed or stays interrupted. New bids are held from the first moment either way.
      let blip: ReturnType<typeof setTimeout> | null = null;
      const rebuild = () => {
        if (blip) { clearTimeout(blip); blip = null; }
        if (pcRef.current !== pc || intentionalStopRef.current) return;
        teardownPc();
        setPublishing(false);
        scheduleReconnectRef.current();
      };
      pc.addEventListener("connectionstatechange", () => {
        if (pcRef.current !== pc) { if (blip) { clearTimeout(blip); blip = null; } return; }
        const state = pc.connectionState;
        if (state === "failed" || state === "closed") rebuild();
        else if (state === "disconnected") {
          if (intentionalStopRef.current || blip) return;
          setPublishState("reconnecting");
          blip = setTimeout(() => { blip = null; if (pcRef.current === pc && pc.connectionState !== "connected") rebuild(); }, BROADCAST_BLIP_GRACE_MS);
        } else if (state === "connected") {
          reconnectAttemptsRef.current = 0;
          if (blip) { clearTimeout(blip); blip = null; setPublishState("live"); }
        }
      });
      setPublishState(reconnectAttemptsRef.current > 0 ? "reconnecting" : "connecting");

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const { answer, resourceUrl } = await exchangeWhipOffer(whipUrl, offer.sdp);
      whipResRef.current = resourceUrl;
      if (intentionalStopRef.current || pcRef.current !== pc) { pc.close(); return; }
      await pc.setRemoteDescription({ type: "answer", sdp: answer });
      if (!(await waitForLiveConnection(pc)) || intentionalStopRef.current || pcRef.current !== pc) {
        throw new Error('Broadcast connection was not ready. Please retry.');
      }
      setPublishing(true);
      setPublishState("live");
      connectMsRef.current = Math.round(performance.now() - publishStartedAt);
      if (everConnectedRef.current) reconnectCountRef.current += 1;
      sendSampleRef.current = null;
      everConnectedRef.current = true;
      setEverConnected(true);
      // A note about the microphone stays; a connection warning is over.
      setError((current) => (current && /broadcast/i.test(current) ? null : current));
      reconnectAttemptsRef.current = 0;
      void requestWakeLock();
    } catch {
      // Network/browser exceptions can contain the private request URL as well.
      teardownPc();
      setPublishing(false);
      // A failed attempt is not the end of the show: keep trying until the host stops or the connection returns.
      if (!intentionalStopRef.current) scheduleReconnectRef.current();
    }
  }, [whipUrl, teardownPc, requestWakeLock]);
  // The broadcast reconnects for as long as the show is on: quickly at first, then every 15 seconds.
  const scheduleReconnectRef = useRef<() => void>(() => {});
  scheduleReconnectRef.current = () => {
    if (intentionalStopRef.current) return;
    const attempt = reconnectAttemptsRef.current + 1;
    reconnectAttemptsRef.current = attempt;
    setPublishState("reconnecting");
    if (attempt === 3) setError(everConnectedRef.current
      ? "Your broadcast lost its connection. Reconnecting automatically — bids, orders and chat are safe."
      : "Your camera works, but the broadcast cannot reach the video service from this device yet. Check the internet connection (some office or public networks block live video). It keeps trying by itself.");
    const delay = Math.min(15000, 500 * 2 ** Math.min(attempt - 1, 5));
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = setTimeout(() => { reconnectTimerRef.current = null; void startPublish(); }, delay);
  };

  const stopPublish = useCallback(() => {
    intentionalStopRef.current = true;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    teardownPc();
    releaseWakeLock();
    setPublishing(false);
    setPublishState("idle");
  }, [teardownPc, releaseWakeLock]);

  // Re-acquire wake lock when the tab returns to foreground (browsers drop it on hide).
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      if (publishing) void requestWakeLock();
      // Back from the lock screen or another app: reconnect now instead of waiting for the next timed attempt.
      else if (!intentionalStopRef.current && whipUrl && !pcRef.current && reconnectAttemptsRef.current > 0) {
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
        void startPublish();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [publishing, requestWakeLock, whipUrl, startPublish]);

  // Kick a reconnect immediately when the device comes back online.
  useEffect(() => {
    const onOnline = () => {
      if (intentionalStopRef.current) return;
      if (!whipUrl || pcRef.current) return;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = setTimeout(() => { void startPublish(); }, 300);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [whipUrl, startPublish]);

  // Auto-publish once we have at least one source + WHIP URL
  useEffect(() => {
    if (!autoPublish || !whipUrl) return;
    if (intentionalStopRef.current || reconnectTimerRef.current || reconnectAttemptsRef.current > 0) return;
    if (publishing) return;
    if (sources.length === 0) return;
    startPublish();
  }, [autoPublish, whipUrl, sources.length, publishing, startPublish]);

  // Reconnect new audio sources without restarting WHIP
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const dest = audioDestRef.current;
    if (!ctx || !dest) return;
    sources.forEach((s) => {
      if (audioNodesRef.current.has(s.id) || s.muted) return;
      const at = s.stream.getAudioTracks();
      if (at.length === 0) return;
      try {
        const node = ctx.createMediaStreamSource(new MediaStream(at));
        node.connect(dest);
        if (analyserRef.current) node.connect(analyserRef.current);
        audioNodesRef.current.set(s.id, node);
      } catch {}
    });
    checkAudioRef.current();
  }, [sources]);

  // ─── Sound health: is the host's microphone really reaching the broadcast? ─────────────────────────────
  // "suspended": the browser paused the sound mixer (viewers hear silence). "no_microphone": no working microphone
  // is attached to any camera that is not muted. Both are repaired automatically where the browser allows it, and
  // the host is told while they last, because the picture looks perfectly normal either way.
  const checkAudio = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || !pcRef.current) { setAudioIssue(null); return; }
    const cams = sourcesRef.current.filter((x) => x.kind === "camera");
    if (cams.length > 0 && cams.every((x) => x.muted)) { setAudioIssue(null); return; }
    if (ctx.state !== "running") { void ctx.resume().catch(() => {}); setAudioIssue("suspended"); return; }
    const hasMic = sourcesRef.current.some((x) => !x.muted && x.stream.getAudioTracks().some((t) => t.readyState === "live" && t.enabled));
    setAudioIssue(hasMic ? null : "no_microphone");
  }, []);
  checkAudioRef.current = checkAudio;

  /** Turns the sound back on: restarts the mixer and, when no microphone is attached, asks for one and adds it to the first camera. */
  const fixAudio = useCallback(async (): Promise<boolean> => {
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state !== "running") await ctx.resume().catch(() => {});
    const hasMic = sourcesRef.current.some((x) => x.stream.getAudioTracks().some((t) => t.readyState === "live"));
    if (!hasMic && !micRepairRef.current) {
      micRepairRef.current = true;
      try {
        const owner = sourcesRef.current.find((x) => x.kind === "camera");
        const mic = owner ? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, ...(micDeviceIdRef.current ? { deviceId: { ideal: micDeviceIdRef.current } } : {}) } }).catch(() => null) : null;
        const track = mic?.getAudioTracks()[0];
        if (owner && track) {
          owner.stream.getAudioTracks().forEach((t) => { try { owner.stream.removeTrack(t); t.stop(); } catch { /* already gone */ } });
          owner.stream.addTrack(track);
          track.enabled = !owner.muted;
          rewireAudioRef.current(owner.id);
          setMicNote(null);
        }
      } finally { micRepairRef.current = false; }
    }
    checkAudio();
    return audioCtxRef.current?.state === "running" && sourcesRef.current.some((x) => x.stream.getAudioTracks().some((t) => t.readyState === "live"));
  }, [checkAudio]);

  /** How loud the outgoing sound is right now, 0 to 1. 0 while nothing is being sent. */
  const getMicLevel = useCallback((): number => {
    const analyser = analyserRef.current;
    if (!analyser || audioCtxRef.current?.state !== "running") return 0;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
    return Math.min(1, Math.sqrt(sum / data.length) * 4);
  }, []);

  useEffect(() => {
    if (!publishing) { setAudioIssue(null); return; }
    checkAudio();
    const timer = setInterval(checkAudio, 3000);
    // Any tap or key press is a chance to start a paused mixer; browsers only allow it then.
    const wake = () => { const ctx = audioCtxRef.current; if (ctx && ctx.state !== "running") void ctx.resume().then(checkAudio, () => {}); };
    window.addEventListener("pointerdown", wake); window.addEventListener("keydown", wake);
    return () => { clearInterval(timer); window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); };
  }, [publishing, checkAudio]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      sourcesRef.current.forEach((s) => {
        if (s.ownsStream !== false) s.stream.getTracks().forEach((t) => t.stop());
      });
      videoElsRef.current.forEach((v) => {
        detachVideoElement(v);
        v.remove();
      });
      videoElsRef.current.clear();
      heldFramesRef.current.clear();
      playRetryRef.current.clear();
      stopPublish();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Scene presets (persisted) ─────────────────────────────────────────
  const presetsKey = storageKey ? `studio:presets:${storageKey}` : null;
  const [presets, setPresets] = useState<ScenePreset[]>(() => {
    if (typeof window === "undefined" || !presetsKey) return [];
    try {
      return JSON.parse(localStorage.getItem(presetsKey) || "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!presetsKey || typeof window === "undefined") return;
    try {
      localStorage.setItem(presetsKey, JSON.stringify(presets));
    } catch {}
  }, [presets, presetsKey]);

  const savePreset = useCallback((name: string) => {
    const labels: Record<string, string> = {};
    sourcesRef.current.forEach((s) => {
      labels[s.id] = s.label;
    });
    const preset: ScenePreset = {
      id: `pre-${crypto.randomUUID()}`,
      name: name.trim() || `Scene ${Date.now()}`,
      layouts: { ...layoutsRef.current },
      labels,
      scene: sceneRef.current,
    };
    setPresets((prev) => [...prev, preset]);
    return preset.id;
  }, []);

  const loadPreset = useCallback(
    (id: string) => {
      const p = presets.find((x) => x.id === id);
      if (!p) return;
      // map old layout keys to current sources by label match
      const next: Record<string, FreeformLayout> = {};
      const currentByLabel = new Map(sourcesRef.current.map((s) => [s.label, s.id]));
      Object.entries(p.layouts).forEach(([oldId, layout]) => {
        const oldLabel = p.labels[oldId];
        const newId = oldLabel ? currentByLabel.get(oldLabel) : undefined;
        if (newId) next[newId] = layout;
        else if (sourcesRef.current.some((s) => s.id === oldId)) next[oldId] = layout;
      });
      if (Object.keys(next).length) setLayouts((prev) => ({ ...prev, ...next }));
      const legacyScene = p.scene as StudioScene | "pip";
      setScene(legacyScene === "pip" ? "freeform" : legacyScene);
      setExpandedId(null);
    },
    [presets],
  );

  const deletePreset = useCallback((id: string) => {
    setPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // After a source's microphone track is replaced, the mixer must be pointed at the new track or the show goes silent.
  const rewireAudio = useCallback((id: string) => {
    const node = audioNodesRef.current.get(id);
    try { node?.disconnect(); } catch { /* already disconnected */ }
    audioNodesRef.current.delete(id);
    setSources((prev) => { const next = [...prev]; sourcesRef.current = next; return next; });
  }, []);
  rewireAudioRef.current = rewireAudio;

  // Pick microphone — hot-swap the audio track on whichever camera source owns audio.
  const setMicDevice = useCallback(async (deviceId: string | null) => {
    setMicDeviceIdState(deviceId);
    try {
      if (typeof window !== "undefined") {
        if (deviceId) window.localStorage.setItem("pb:studio:micDeviceId", deviceId);
        else window.localStorage.removeItem("pb:studio:micDeviceId");
      }
    } catch {/* ignore */}
    const audioOwner = sourcesRef.current.find(
      (s) => s.kind === "camera" && s.stream.getAudioTracks().length > 0,
    ) ?? sourcesRef.current.find((s) => s.kind === "camera" && s.ownsStream !== false);
    if (!audioOwner) return;
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          ...(deviceId ? { deviceId: { exact: deviceId } as any } : {}),
        },
      });
      const newTrack = newStream.getAudioTracks()[0];
      if (!newTrack) return;
      audioOwner.stream.getAudioTracks().forEach((t) => {
        try { audioOwner.stream.removeTrack(t); t.stop(); } catch {/* ignore */}
      });
      audioOwner.stream.addTrack(newTrack);
      rewireAudio(audioOwner.id);
      setMicNote(null);
    } catch (e: any) {
      setError(e?.message || "Could not switch microphone");
    }
  }, [rewireAudio]);

  // ─── Camera pause, front/rear switch and automatic recovery ─────────────
  const setCameraPaused = useCallback((paused: boolean) => {
    cameraPausedRef.current = paused;
    setCameraPausedState(paused);
    // The lens really stops sending while paused; viewers get the "Camera paused" card drawn into the picture.
    sourcesRef.current.forEach((s) => { if (s.kind === "camera" && s.ownsStream !== false) s.stream.getVideoTracks().forEach((t) => { t.enabled = !paused; }); });
  }, []);

  // Opening a camera takes time. If the seller removed or replaced that camera meanwhile, the stream that arrives
  // has no owner: it must be stopped at once, or it keeps holding the device and every later attempt to add the
  // same camera fails with "the camera did not open" (reported as "connected to another device").
  const swapCameraVideo = useCallback(async (id: string, video: MediaTrackConstraints, opts: { releaseFirst?: boolean } = {}) => {
    const source = sourcesRef.current.find((s) => s.id === id);
    if (!source) return false;
    const dropOld = () => source.stream.getVideoTracks().forEach((t) => { try { source.stream.removeTrack(t); t.stop(); } catch { /* already gone */ } });
    // Phones open one lens at a time, and a stopped USB camera must be let go before it is opened again.
    if (opts.releaseFirst) { dropOld(); await wait(200); }
    const fresh = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    const track = fresh.getVideoTracks()[0];
    const current = sourcesRef.current.find((s) => s.id === id);
    if (!track || !current || current.stream !== source.stream) { fresh.getTracks().forEach((t) => { try { t.stop(); } catch { /* already gone */ } }); return false; }
    dropOld();
    source.stream.addTrack(track);
    track.enabled = !cameraPausedRef.current;
    const el = videoElsRef.current.get(id);
    if (el) { el.srcObject = source.stream; void el.play().catch(() => {}); }
    const deviceId = track.getSettings().deviceId;
    setSources((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, ...(deviceId ? { deviceId } : {}), } : s));
      sourcesRef.current = next;
      return next;
    });
    return true;
  }, []);

  /** Front ↔ rear on phones and tablets. False when the device has no other lens. */
  const flipCamera = useCallback(async () => {
    const source = sourcesRef.current.find((s) => s.kind === "camera" && s.ownsStream !== false);
    if (!source) return false;
    const facing = source.stream.getVideoTracks()[0]?.getSettings().facingMode;
    const next = facing === "environment" ? "user" : "environment";
    const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
    try { return await swapCameraVideo(source.id, { facingMode: { exact: next }, ...size }, { releaseFirst: true }); }
    catch {
      // The other lens did not open: bring the first one back so the show keeps its picture.
      const back = await swapCameraVideo(source.id, facing ? { facingMode: { ideal: facing }, ...size } : size).catch(() => false);
      if (!back) setLostSourceIds((prev) => (prev.includes(source.id) ? prev : [...prev, source.id]));
      setError("This device has no second camera to switch to.");
      return false;
    }
  }, [swapCameraVideo]);

  // A camera or microphone can stop on its own: a USB cable moves, the phone takes a call, another app grabs the
  // lens. The source is kept in place (layout, name and settings unchanged) and reopened automatically, again on
  // every device change and when the page returns to the front, until it works or the host removes it.
  const watchedTracksRef = useRef<WeakSet<MediaStreamTrack>>(new WeakSet());
  const recoveringRef = useRef<Set<string>>(new Set());
  const lastRecoverErrorRef = useRef<Map<string, string>>(new Map());
  const [recoveringIds, setRecoveringIds] = useState<string[]>([]);
  const recoverSource = useCallback(async (id: string) => {
    const source = sourcesRef.current.find((s) => s.id === id);
    if (!source || source.ownsStream === false || recoveringRef.current.has(id)) return;
    recoveringRef.current.add(id);
    setRecoveringIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    try {
      if (source.kind === "camera" && !hasLiveVideoTrack(source.stream)) {
        const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
        let ok = false;
        let failure: unknown = null;
        if (source.deviceId) ok = await swapCameraVideo(id, { ...size, deviceId: { exact: source.deviceId } }).catch((e) => { failure = e; return false; });
        // Only a single-camera show may fall back to "any camera"; with several, another lens would show the wrong view.
        if (!ok && sourcesRef.current.filter((s) => s.kind === "camera").length === 1) ok = await swapCameraVideo(id, size).catch((e) => { failure = e; return false; });
        if (!ok) { if (failure) lastRecoverErrorRef.current.set(id, cameraErrorMessage(failure)); return; }
        lastRecoverErrorRef.current.delete(id);
      }
      const audio = source.stream.getAudioTracks();
      if (source.kind === "camera" && audio.length > 0 && audio.every((t) => t.readyState === "ended")) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, ...(micDeviceIdRef.current ? { deviceId: { ideal: micDeviceIdRef.current } } : {}) } }).catch(() => null);
        const track = mic?.getAudioTracks()[0];
        if (track) {
          audio.forEach((t) => { try { source.stream.removeTrack(t); } catch { /* already gone */ } });
          source.stream.addTrack(track);
          track.enabled = !source.muted;
          rewireAudio(id);
        }
      }
      setLostSourceIds((prev) => prev.filter((x) => x !== id));
    } finally { recoveringRef.current.delete(id); setRecoveringIds((prev) => prev.filter((x) => x !== id)); }
  }, [swapCameraVideo, rewireAudio]);

  /** Lets a camera go and opens it again in the same window. Used when it is connected but sends no picture. */
  const restartCamera = useCallback(async (id: string) => {
    const source = sourcesRef.current.find((s) => s.id === id);
    if (!source || source.kind !== "camera" || source.ownsStream === false || recoveringRef.current.has(id)) return false;
    recoveringRef.current.add(id);
    setRecoveringIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    try {
      const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
      const deviceId = hardwareIdOf(source) ?? source.deviceId;
      const ok = await swapCameraVideo(id, deviceId ? { ...size, deviceId: { exact: deviceId } } : size, { releaseFirst: true })
        .catch((e) => { lastRecoverErrorRef.current.set(id, cameraErrorMessage(e)); return false; });
      // Not back yet: it is listed as disconnected and the automatic reconnection takes over.
      if (!ok) setLostSourceIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      else { lastRecoverErrorRef.current.delete(id); setLostSourceIds((prev) => prev.filter((x) => x !== id)); }
      return ok;
    } finally { recoveringRef.current.delete(id); setRecoveringIds((prev) => prev.filter((x) => x !== id)); }
  }, [swapCameraVideo]);

  /** The seller's own Reconnect button: one attempt now, with the real reason if it fails. Never touches other cameras. */
  const reconnectSource = useCallback(async (id: string) => {
    const source = sourcesRef.current.find((s) => s.id === id);
    if (!source) return false;
    setLostSourceIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    for (let i = 0; i < 30 && recoveringRef.current.has(id); i += 1) await wait(200); // an automatic attempt is already running
    if (!hasLiveVideoTrack(source.stream)) await recoverSource(id);
    // Connected but sending no picture: reconnecting really restarts the camera instead of reporting it as fine.
    else if (source.ownsStream !== false && source.stream.getVideoTracks().some((t) => t.readyState === "live" && t.muted)) await restartCamera(id);
    else setLostSourceIds((prev) => prev.filter((x) => x !== id));
    const now = sourcesRef.current.find((s) => s.id === id);
    const ok = !!now && hasLiveVideoTrack(now.stream);
    if (!ok) setError(lastRecoverErrorRef.current.get(id) ?? cameraErrorMessage({ name: "NotFoundError" }));
    else setError(null);
    return ok;
  }, [recoverSource, restartCamera]);
  reconnectRef.current = reconnectSource;

  /** Puts another camera in this camera's place. Its name, position and size stay; the show is never interrupted. */
  const replaceCamera = useCallback(async (id: string, deviceId: string) => {
    const source = sourcesRef.current.find((s) => s.id === id);
    if (!source || source.kind !== "camera" || source.ownsStream === false) return false;
    if (sourcesRef.current.some((s) => s.id !== id && s.kind === "camera" && s.deviceId === deviceId && hasLiveVideoTrack(s.stream))) { setError("That camera is already in your show. Pick a different one."); return false; }
    const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    const previous = source.deviceId;
    try {
      const ok = await swapCameraVideo(id, { ...size, deviceId: { exact: deviceId } });
      if (ok) { setLostSourceIds((prev) => prev.filter((x) => x !== id)); setError(null); }
      return ok;
    } catch (e) {
      setError(cameraErrorMessage(e));
      // The old camera's picture is still running unless it had already stopped.
      if (previous && !hasLiveVideoTrack(source.stream)) setLostSourceIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      return false;
    }
  }, [swapCameraVideo]);

  useEffect(() => {
    for (const s of sources) {
      if (s.ownsStream === false) continue;
      for (const track of s.stream.getTracks()) {
        if (watchedTracksRef.current.has(track)) continue;
        watchedTracksRef.current.add(track);
        track.addEventListener("ended", () => {
          if (!sourcesRef.current.some((x) => x.id === s.id && x.stream.getTracks().includes(track))) return; // removed on purpose
          setLostSourceIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
          void recoverSource(s.id);
        });
      }
    }
    setLostSourceIds((prev) => { const next = prev.filter((id) => sources.some((s) => s.id === id)); return next.length === prev.length ? prev : next; });
  }, [sources, recoverSource]);

  useEffect(() => {
    if (lostSourceIds.length === 0) return;
    const retry = () => { if (document.visibilityState === "visible") lostSourceIds.forEach((id) => { void recoverSource(id); }); };
    const timer = setInterval(retry, 5000);
    navigator.mediaDevices?.addEventListener?.("devicechange", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearInterval(timer);
      navigator.mediaDevices?.removeEventListener?.("devicechange", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [lostSourceIds, recoverSource]);

  // A camera can stay connected and stop sending pictures (a loose USB connection, the system pausing it). Its last
  // picture stays on screen; after ten seconds without a new one it is restarted in its own window, a few times at
  // most, and never while the host paused the camera or the page is in the background.
  const stalledRef = useRef<Map<string, { since: number; restarts: number; lastRestart: number }>>(new Map());
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const pageVisible = document.visibilityState === "visible";
      for (const s of sourcesRef.current) {
        if (s.kind !== "camera" || s.ownsStream === false) continue;
        const entry = stalledRef.current.get(s.id) ?? { since: 0, restarts: 0, lastRestart: 0 };
        stalledRef.current.set(s.id, entry);
        const track = s.stream.getVideoTracks().find((t) => t.readyState === "live");
        if (!track || !track.muted || !pageVisible || cameraPausedRef.current) { entry.since = 0; if (track && !track.muted) entry.restarts = 0; continue; }
        if (!entry.since) entry.since = now;
        if (shouldRestartStalledCamera({ silentForMs: now - entry.since, pageVisible, cameraPaused: cameraPausedRef.current, restartsSoFar: entry.restarts, sinceLastRestartMs: now - entry.lastRestart })) {
          entry.restarts += 1; entry.lastRestart = now; entry.since = now;
          void restartCamera(s.id);
        }
      }
      for (const id of Array.from(stalledRef.current.keys())) if (!sourcesRef.current.some((s) => s.id === id)) stalledRef.current.delete(id);
    }, 2000);
    return () => clearInterval(timer);
  }, [restartCamera]);

  // Layout choice is remembered on this device and a preset always replaces an expanded tile.
  const chooseScene = useCallback((next: StudioScene) => {
    if (next !== "freeform") setExpandedId(null);
    setScene(next);
    try { window.localStorage.setItem("pb:studio:scene", next); } catch { /* private mode */ }
  }, []);
  const restoredSceneRef = useRef(false);
  useEffect(() => {
    if (restoredSceneRef.current || sources.length === 0) return;
    restoredSceneRef.current = true;
    try {
      const saved = window.localStorage.getItem("pb:studio:scene");
      if (saved === "solo" || saved === "split" || saved === "grid" || saved === "freeform") setScene(saved);
    } catch { /* private mode */ }
  }, [sources.length]);


  /** What this device really sent in the last few seconds, or null while the broadcast is not connected. */
  const readBroadcastStats = useCallback(async (): Promise<string[] | null> => {
    const pc = pcRef.current;
    if (!pc || pc.connectionState !== "connected") return null;
    const sample = await readSendSample(pc).catch(() => null);
    if (!sample) return null;
    const summary = summarizeSend(sendSampleRef.current, sample, FPS);
    sendSampleRef.current = sample;
    return summary ? sendLines(summary, { cameraStartMs: cameraStartMsRef.current, connectMs: connectMsRef.current, reconnects: reconnectCountRef.current }) : [];
  }, []);

  return {
    sources,
    scene,
    activeId,
    publishing,
    publishState,
    everConnected,
    audioIssue,
    fixAudio,
    getMicLevel,
    cameraPaused,
    setCameraPaused,
    flipCamera,
    lostSourceIds,
    recoveringIds,
    reconnectSource,
    replaceCamera,
    error,
    errorDetail,
    micNote,
    cameraDevices,
    audioDevices,
    micDeviceId,
    setMicDevice,
    layouts,
    expandedId,
    snapEnabled,
    presets,
    canvas: canvasEl,
    canvasW: CANVAS_W,
    canvasH: CANVAS_H,
    setScene: chooseScene,
    setActiveId,
    setSnapEnabled,
    refreshDevices,
    requestCameraPermission,
    readBroadcastStats,
    addCamera,
    addScreen,
    addExternalStream,
    removeSource,
    toggleVisible,
    toggleMute,
    renameSource,
    toggleLock,
    setFit,
    updateCameraSettings,
    getCameraTrackCapabilities,

    setLayout,
    bringToFront,
    sendToBack,
    expandSource,
    resetLayouts,
    savePreset,
    loadPreset,
    deletePreset,
    startPublish,
    stopPublish,
    clearError: () => { setError(null); setErrorDetail(null); },
  };
}

export type StudioPublishState = "idle" | "connecting" | "live" | "reconnecting";

/** What viewers see while the host has paused the camera: the show is still on, nothing is broken. */
function drawPausedCard(ctx: CanvasRenderingContext2D) {
  const gradient = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  gradient.addColorStop(0, "#0b0b0d");
  gradient.addColorStop(1, "#1c1608");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = "rgba(212,175,55,0.55)";
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, CANVAS_W - 48, CANVAS_H - 48);
  ctx.textAlign = "center";
  ctx.fillStyle = "#d4af37";
  ctx.font = "bold 30px system-ui";
  ctx.fillText("PULLBID LIVE", CANVAS_W / 2, CANVAS_H / 2 - 70);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 54px system-ui";
  ctx.fillText("Camera paused", CANVAS_W / 2, CANVAS_H / 2 + 6);
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.font = "26px system-ui";
  ctx.fillText("The show is still live. The host will be right back.", CANVAS_W / 2, CANVAS_H / 2 + 58);
  // A moving dot keeps frames flowing so players never mistake the pause for a dropped stream.
  const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 400);
  ctx.fillStyle = `rgba(212,175,55,${0.35 + 0.65 * pulse})`;
  ctx.beginPath();
  ctx.arc(CANVAS_W / 2, CANVAS_H / 2 + 110, 8, 0, Math.PI * 2);
  ctx.fill();
}

// ─── Layout helpers ──────────────────────────────────────────────────────
type Tile = { source: StudioSource; x: number; y: number; w: number; h: number };

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}
function clamp01(n: number) {
  return clamp(n, 0, 1);
}

/** Solo, Split and Grid windows in canvas pixels, from the one rule buyers are also told (presetRects). */
function layoutTiles(scene: Exclude<StudioScene, "freeform">, featured: StudioSource, others: StudioSource[]): Tile[] {
  const ordered = [featured, ...others];
  const rects = presetRects(scene, ordered.map((s) => s.id));
  return ordered.flatMap((source) => {
    const r = rects[source.id];
    return r ? [{ source, x: r.x * CANVAS_W, y: r.y * CANVAS_H, w: r.w * CANVAS_W, h: r.h * CANVAS_H }] : [];
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  v: HTMLVideoElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  drawFit(ctx, v, x, y, w, h, "cover");
}

function drawFit(
  ctx: CanvasRenderingContext2D,
  v: HTMLVideoElement | HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
  fit: "cover" | "contain",
  filter: string = "none",
) {
  const box = fitRect("videoWidth" in v ? v.videoWidth : v.width, "videoHeight" in v ? v.videoHeight : v.height, x, y, w, h, fit);
  if (!box) return;
  const { x: dx, y: dy, w: dw, h: dh } = box;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (fit === "contain") {
    ctx.fillStyle = "#000";
    ctx.fillRect(x, y, w, h);
  }
  (ctx as any).filter = filter;
  ctx.drawImage(v, dx, dy, dw, dh);
  (ctx as any).filter = "none";

  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
}

