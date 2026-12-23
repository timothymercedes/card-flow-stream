import { openCameraWithOptionalMic, type MediaRequest } from './cameraOpen';
import { sellerCameraName } from './liveCompanion';
import { releaseStudioCameraStreams, type StudioCameraHandoff } from './studioCameraHandoff';

/** Flex-only preflight. Keep the acquired tracks alive for the existing live-room handoff. */
export async function prepareFlexCameras(ids: readonly string[], media: {
  getUserMedia: MediaRequest;
  enumerateDevices: () => Promise<readonly MediaDeviceInfo[]>;
}, stillWanted: () => boolean = () => true): Promise<StudioCameraHandoff[]> {
  const opened: StudioCameraHandoff[] = [];
  const selected = [...new Set(ids.filter(Boolean))].slice(0, 3);
  // With no selection, open the default camera while the Go Live gesture is still active.
  const requests = selected.length ? selected : [''];
  try {
    for (const id of requests) {
      if (!stillWanted()) throw new Error('Camera setup cancelled.');
      const { stream } = await openCameraWithOptionalMic(media.getUserMedia,
        { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...(id ? { deviceId: { exact: id } } : {}) },
        opened.length === 0 ? { echoCancellation: true, noiseSuppression: true } : false);
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== 'live') {
        stream.getTracks().forEach(t => t.stop());
        throw new Error('The selected camera did not provide a picture.');
      }
      const deviceId = track.getSettings().deviceId || id;
      opened.push({ stream, deviceId, label: sellerCameraName(track.label, opened.length + 1) });
      if (!stillWanted()) throw new Error('Camera setup cancelled.');
    }
    // Device metadata is optional: a refused enumeration must not discard working cameras.
    const devices = await media.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
    for (const source of opened) {
      const device = devices.find(d => d.kind === 'videoinput' && d.deviceId === source.deviceId);
      if (device?.groupId) source.groupId = device.groupId;
    }
    if (!stillWanted()) throw new Error('Camera setup cancelled.');
    return opened;
  } catch (error) {
    releaseStudioCameraStreams(opened);
    throw error;
  }
}
