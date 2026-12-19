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
