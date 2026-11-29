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

export function canAddCamera(sources: CameraSourceLike[], maximum = 3) {
  return sources.filter(source => source.kind === 'camera' && hasLiveVideoTrack(source.stream)).length < maximum;
}

export function shouldReleaseReplacedStream(current: MediaStream, next: MediaStream, ownsStream = true) {
  return ownsStream && current !== next;
}
