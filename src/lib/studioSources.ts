export type CameraSourceLike = {
  kind: 'camera' | 'screen' | 'phone';
  label: string;
  stream: MediaStream;
  deviceId?: string;
};

export function hasLiveVideoTrack(stream: MediaStream) {
  return stream.getVideoTracks().some(track => track.readyState === 'live');
}

export function cameraRequestKey(deviceId?: string) {
  return deviceId ? `device:${deviceId}` : 'default';
}

/** The hardware id the browser reports for the camera a source is showing right now, when it reports one. */
export function hardwareIdOf(source: CameraSourceLike): string | undefined {
  const reported = source.stream.getVideoTracks()[0]?.getSettings?.().deviceId;
  return reported || undefined;
}

export function matchesCameraDevice(source: CameraSourceLike, devices: MediaDeviceInfo[], deviceId?: string) {
  if (source.kind !== 'camera' || !hasLiveVideoTrack(source.stream) || !deviceId) return false;
  // What the browser reports for the running picture comes first: a camera handed over from the pre-live check can
  // carry another identifier, and opening its device a second time blanks the picture already on air.
  const hardware = hardwareIdOf(source);
  if (hardware) return hardware === deviceId;
  if (source.deviceId) return source.deviceId === deviceId;
  const device = devices.find(candidate => candidate.deviceId === deviceId);
  const trackLabel = source.stream.getVideoTracks()[0]?.label;
  return !!device?.label && (source.label === device.label || trackLabel === device.label);
}

/** A disconnected camera stays listed until the seller removes it (Owner rule, Dec 19 2026), so it still counts. */
export function canAddCamera(sources: CameraSourceLike[], maximum = 3) {
  return sources.filter(source => source.kind === 'camera').length < maximum;
}

/** The listed camera for this device that has lost its picture: adding that device again reconnects it in place. */
export function disconnectedCameraFor<S extends CameraSourceLike & { id: string }>(sources: S[], deviceId?: string): S | null {
  if (!deviceId) return null;
  return sources.find(source => source.kind === 'camera' && source.deviceId === deviceId && !hasLiveVideoTrack(source.stream)) ?? null;
}

export function shouldReleaseReplacedStream(current: MediaStream, next: MediaStream, ownsStream = true) {
  return ownsStream && current !== next;
}

export type TileLayout = { x: number; y: number; w: number; h: number; z: number };
const INSET_CORNERS: readonly (readonly [number, number])[] = [[0.68, 0.66], [0.02, 0.66], [0.68, 0.04], [0.02, 0.04]];
/**
 * Where a newly added picture goes in the frame sent to viewers (fractions of the frame). The first one fills the
 * whole frame, so a one-camera show is never a small tile in a black picture; later ones are small windows in the
 * corners, drawn on top, which the seller can move and resize.
 */
export function defaultTileLayout(index: number): TileLayout {
  if (!(index > 0)) return { x: 0, y: 0, w: 1, h: 1, z: 1 };
  const corner = INSET_CORNERS[(Math.floor(index) - 1) % INSET_CORNERS.length] ?? [0.68, 0.66];
  return { x: corner[0], y: corner[1], w: 0.3, h: 0.3, z: Math.floor(index) + 1 };
}

/**
 * The camera "Add camera" opens when the seller has not picked one: the first camera of this device that is not
 * already in the show. Opening a camera that is already on air a second time restarts it on many systems and
 * blanks the picture viewers are watching, so a camera in the show (connected or waiting to reconnect) is never
 * offered again. Null when every camera is in use.
 */
export function nextFreeCamera<D extends { deviceId: string; label?: string }>(sources: CameraSourceLike[], devices: readonly D[]): D | null {
  const cameras = sources.filter(source => source.kind === 'camera');
  const usedIds = new Set(cameras.flatMap(source => [source.deviceId, hardwareIdOf(source)]).filter((id): id is string => !!id));
  // Two cameras of the same model carry the same name, so a name alone never proves a camera is in the show. Names
  // are used only for a camera in the show whose identifier the browser did not report, and each such camera
  // accounts for one device of that name, not for all of them.
  const known = new Set(devices.map(device => device.deviceId));
  const unidentified = new Map<string, number>();
  for (const source of cameras) {
    if ([source.deviceId, hardwareIdOf(source)].some(id => !!id && known.has(id))) continue;
    const label = source.stream.getVideoTracks()[0]?.label;
    if (label) unidentified.set(label, (unidentified.get(label) ?? 0) + 1);
  }
  for (const device of devices) {
    if (!device.deviceId || usedIds.has(device.deviceId)) continue;
    const taken = device.label ? unidentified.get(device.label) ?? 0 : 0;
    if (taken > 0) { unidentified.set(device.label!, taken - 1); continue; }
    return device;
  }
  return null;
}

/** Keeps a camera window inside the picture sent to viewers, so no part of it is cut off at an edge. */
export function keepTileOnStage<T extends { x: number; y: number; w: number; h: number }>(tile: T, minimum = 0.1): T {
  const w = Math.min(1, Math.max(minimum, tile.w)), h = Math.min(1, Math.max(minimum, tile.h));
  return { ...tile, w, h, x: Math.min(1 - w, Math.max(0, tile.x)), y: Math.min(1 - h, Math.max(0, tile.y)) };
}

/**
 * The part of a camera window its picture really covers (fractions of the window). In Fit mode the whole picture is
 * shown, so a picture of another shape leaves empty bands; in Fill mode it covers the whole window.
 */
export function shownPictureBox(windowW: number, windowH: number, pictureAspect: number | null | undefined, fit: 'cover' | 'contain') {
  if (fit === 'cover' || !pictureAspect || !(pictureAspect > 0) || !(windowW > 0) || !(windowH > 0)) return { x: 0, y: 0, w: 1, h: 1 };
  const windowAspect = windowW / windowH;
  if (pictureAspect >= windowAspect) { const h = windowAspect / pictureAspect; return { x: 0, y: (1 - h) / 2, w: 1, h }; }
  const w = pictureAspect / windowAspect;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** Sizes tried, largest first, for a second or third camera that will not start at full size on a shared connection. */
export const EXTRA_CAMERA_SIZES = [{ w: 640, h: 360, fps: 30 }, { w: 640, h: 360, fps: 15 }, { w: 320, h: 240, fps: 15 }] as const;

/**
 * Where a camera's picture is drawn inside its window, in the window's own units. Fit keeps the whole picture and
 * its shape (never stretched, never cut); Fill covers the window and lets the edges fall outside it.
 */
export function fitRect(pictureW: number, pictureH: number, x: number, y: number, w: number, h: number, fit: 'cover' | 'contain') {
  if (!(pictureW > 0) || !(pictureH > 0)) return null;
  const scale = fit === 'cover' ? Math.max(w / pictureW, h / pictureH) : Math.min(w / pictureW, h / pictureH);
  const dw = pictureW * scale, dh = pictureH * scale;
  return { x: x + (w - dw) / 2, y: y + (h - dh) / 2, w: dw, h: dh };
}

/** A camera that is connected but has sent no picture for this long is restarted by itself. */
export const STALLED_CAMERA_MS = 10_000;
/** After this many automatic restarts the camera is left for the host's own Reconnect button. */
export const STALLED_CAMERA_RESTARTS = 3;
/**
 * Whether a silent camera should be restarted now. Never while the host paused the camera or the page is in the
 * background (browsers stop cameras there and bring them back themselves), and never more than a few times.
 */
export function shouldRestartStalledCamera(input: { silentForMs: number; pageVisible: boolean; cameraPaused: boolean; restartsSoFar: number; sinceLastRestartMs: number }) {
  if (!input.pageVisible || input.cameraPaused) return false;
  if (input.restartsSoFar >= STALLED_CAMERA_RESTARTS) return false;
  return input.silentForMs >= STALLED_CAMERA_MS && input.sinceLastRestartMs >= 30_000;
}

/** How long a broadcast connection may report a short interruption before it is rebuilt. Most return by themselves. */
export const BROADCAST_BLIP_GRACE_MS = 4_000;
