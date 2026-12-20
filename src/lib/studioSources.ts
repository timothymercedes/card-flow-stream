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

export function matchesCameraDevice(source: CameraSourceLike, devices: MediaDeviceInfo[], deviceId?: string) {
  if (source.kind !== 'camera' || !hasLiveVideoTrack(source.stream) || !deviceId) return false;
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
  const usedIds = new Set(cameras.flatMap(source => [source.deviceId, source.stream.getVideoTracks()[0]?.getSettings?.().deviceId]).filter((id): id is string => !!id));
  const usedLabels = new Set(cameras.map(source => source.stream.getVideoTracks()[0]?.label).filter((label): label is string => !!label));
  return devices.find(device => !!device.deviceId && !usedIds.has(device.deviceId) && !(device.label && usedLabels.has(device.label))) ?? null;
}

/** Sizes tried, largest first, for a second or third camera that will not start at full size on a shared connection. */
export const EXTRA_CAMERA_SIZES = [{ w: 640, h: 360, fps: 30 }, { w: 640, h: 360, fps: 15 }, { w: 320, h: 240, fps: 15 }] as const;
