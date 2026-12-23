import { describe, expect, it, vi } from 'vitest';
import { prepareFlexCameras } from '@/lib/flexCameraSetup';
import { stashStudioCameraStreams, takeStudioCameraStreams } from '@/lib/studioCameraHandoff';

function camera(id: string, live = true) {
  const stop = vi.fn();
  const track = { label: id, readyState: live ? 'live' : 'ended', getSettings: () => ({ deviceId: id }), stop };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, stop };
}
describe('Flex camera startup and Auction-compatible handoff', () => {
  it('opens the default camera at the existing 720p/30fps target, with an optional microphone', async () => {
    const cam = camera('default'); const getUserMedia = vi.fn().mockResolvedValue(cam.stream);
    const result = await prepareFlexCameras([], { getUserMedia, enumerateDevices: async () => [] });
    expect(getUserMedia).toHaveBeenCalledWith({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: { echoCancellation: true, noiseSuppression: true } });
    expect(result[0]?.stream).toBe(cam.stream); expect(cam.stop).not.toHaveBeenCalled();
  });
  it('keeps three distinct selected cameras in order and takes microphone audio only once', async () => {
    const cams = [camera('a'), camera('b'), camera('c')];
    const getUserMedia = vi.fn(); cams.forEach(c => getUserMedia.mockResolvedValueOnce(c.stream));
    const result = await prepareFlexCameras(['a', 'a', 'b', 'c', 'd'], { getUserMedia, enumerateDevices: async () => [] });
    expect(result.map(c => c.deviceId)).toEqual(['a', 'b', 'c']);
    expect(getUserMedia).toHaveBeenCalledTimes(3);
    expect(getUserMedia.mock.calls[1]?.[0]).toMatchObject({ video: { deviceId: { exact: 'b' } }, audio: false });
  });
  it('a missing microphone still hands off the working picture', async () => {
    const cam = camera('a'); const getUserMedia = vi.fn().mockRejectedValueOnce(new Error('No mic')).mockResolvedValueOnce(cam.stream);
    const result = await prepareFlexCameras(['a'], { getUserMedia, enumerateDevices: async () => [] });
    expect(result[0]?.stream).toBe(cam.stream); expect(getUserMedia.mock.calls[1]?.[0].audio).toBe(false);
  });
  it('a failed selected camera releases earlier cameras instead of leaking them', async () => {
    const cam = camera('a'); const getUserMedia = vi.fn().mockResolvedValueOnce(cam.stream).mockRejectedValue(new Error('Camera busy'));
    await expect(prepareFlexCameras(['a', 'b'], { getUserMedia, enumerateDevices: async () => [] })).rejects.toThrow('Camera busy');
    expect(cam.stop).toHaveBeenCalledOnce();
  });
  it('leaving during a camera request releases the late stream', async () => {
    let wanted = true; const cam = camera('a');
    const getUserMedia = vi.fn(async () => { wanted = false; return cam.stream; });
    await expect(prepareFlexCameras(['a'], { getUserMedia, enumerateDevices: async () => [] }, () => wanted)).rejects.toThrow('cancelled');
    expect(cam.stop).toHaveBeenCalledOnce();
  });
  it('never passes an ended picture to the room', async () => {
    const cam = camera('a', false);
    await expect(prepareFlexCameras(['a'], { getUserMedia: async () => cam.stream, enumerateDevices: async () => [] })).rejects.toThrow('did not provide a picture');
    expect(cam.stop).toHaveBeenCalledOnce();
  });
  it('enumeration failure does not stop already acquired pictures', async () => {
    const cam = camera('a');
    const result = await prepareFlexCameras(['a'], { getUserMedia: async () => cam.stream, enumerateDevices: async () => { throw new Error('refused'); } });
    expect(result[0]?.stream).toBe(cam.stream); expect(cam.stop).not.toHaveBeenCalled();
  });
  it('uses the existing handoff once without stopping or reacquiring the track', async () => {
    const cam = camera('a'); const getUserMedia = vi.fn().mockResolvedValue(cam.stream);
    const result = await prepareFlexCameras(['a'], { getUserMedia, enumerateDevices: async () => [] });
    stashStudioCameraStreams('flex-test', result);
    expect(takeStudioCameraStreams('flex-test')[0]?.stream).toBe(cam.stream);
    expect(takeStudioCameraStreams('flex-test')).toEqual([]);
    expect(getUserMedia).toHaveBeenCalledOnce(); expect(cam.stop).not.toHaveBeenCalled();
  });
});
