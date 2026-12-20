import { describe, expect, it, vi } from 'vitest';
import { canAddCamera, cameraRequestKey, defaultTileLayout, disconnectedCameraFor, matchesCameraDevice, shouldReleaseReplacedStream } from './studioSources';

const stream = (label: string, readyState: 'live' | 'ended' = 'live') => ({
  getVideoTracks: () => [{ label, readyState }],
}) as unknown as MediaStream;
const device = (deviceId: string, label: string) => ({ deviceId, label }) as MediaDeviceInfo;
const camera = (deviceId: string | undefined, media = stream('USB capture')) => ({ kind: 'camera' as const, label: 'USB capture', stream: media, deviceId });

describe('studio camera sources', () => {
  it('reuses only the exact requested device and never merges two cameras on one hub', () => {
    expect(matchesCameraDevice(camera('usb-1'), [device('usb-1', 'USB capture')], 'usb-1')).toBe(true);
    expect(matchesCameraDevice(camera('usb-1'), [device('usb-2', 'USB capture')], 'usb-2')).toBe(false);
    expect(cameraRequestKey('obs-virtual')).toBe('device:obs-virtual');
  });

  it('falls back to labels only for a default camera and rejects ended tracks', () => {
    expect(matchesCameraDevice(camera(undefined), [device('usb-1', 'USB capture')], 'usb-1')).toBe(true);
    expect(matchesCameraDevice(camera(undefined, stream('USB capture', 'ended')), [device('usb-1', 'USB capture')], 'usb-1')).toBe(false);
  });

  it('allows at most three listed cameras; a disconnected camera stays listed and still counts', () => {
    expect(canAddCamera([camera('1'), camera('2')])).toBe(true);
    expect(canAddCamera([camera('1'), camera('2'), camera('3')])).toBe(false);
    expect(canAddCamera([camera('1'), camera('2'), camera(undefined, stream('stale', 'ended'))])).toBe(false);
  });

  it('adding the device of a disconnected camera finds that camera instead of making a new one', () => {
    const lost = { ...camera('usb', stream('lost', 'ended')), id: 'c2' }, live = { ...camera('built-in'), id: 'c1' };
    expect(disconnectedCameraFor([live, lost], 'usb')?.id).toBe('c2');
    expect(disconnectedCameraFor([live, lost], 'built-in')).toBeNull();
    expect(disconnectedCameraFor([live, lost], undefined)).toBeNull();
  });

  it('releases only an owned, different stream during phone reconnect', () => {
    const oldStream = stream('old'), newStream = stream('new'), stop = vi.fn();
    expect(shouldReleaseReplacedStream(oldStream, newStream)).toBe(true);
    expect(shouldReleaseReplacedStream(oldStream, oldStream)).toBe(false);
    expect(shouldReleaseReplacedStream(oldStream, newStream, false)).toBe(false);
    if (shouldReleaseReplacedStream(oldStream, newStream)) stop();
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('where a new picture goes in the frame viewers receive', () => {
  it('the first camera fills the whole frame, so a one-camera show is centred on every screen', () => {
    expect(defaultTileLayout(0)).toEqual({ x: 0, y: 0, w: 1, h: 1, z: 1 });
  });
  it('later cameras are small windows inside the frame, drawn on top, each in a different corner', () => {
    const tiles = [1, 2, 3, 4].map(defaultTileLayout);
    for (const t of tiles) {
      expect(t.x).toBeGreaterThanOrEqual(0); expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.x + t.w).toBeLessThanOrEqual(1); expect(t.y + t.h).toBeLessThanOrEqual(1);
      expect(t.z).toBeGreaterThan(1);
    }
    expect(new Set(tiles.map((t) => `${t.x},${t.y}`)).size).toBe(4);
  });
});

describe('adding a second and third camera', () => {
  it('"Add camera" without a chosen device opens a camera that is not already on air', async () => {
    const { nextFreeCamera } = await import('./studioSources');
    const onAir = [camera('cam-a', stream('Webcam A')), camera('cam-b', stream('Webcam B'))];
    const devices = [device('cam-a', 'Webcam A'), device('cam-b', 'Webcam B'), device('cam-c', 'Webcam C')];
    expect(nextFreeCamera(onAir, devices)?.deviceId).toBe('cam-c');
  });
  it('a camera waiting to reconnect is not opened a second time', async () => {
    const { nextFreeCamera } = await import('./studioSources');
    const sources = [camera('cam-a', stream('Webcam A')), camera('cam-b', stream('Webcam B', 'ended'))];
    expect(nextFreeCamera(sources, [device('cam-a', 'Webcam A'), device('cam-b', 'Webcam B')])).toBeNull();
  });
  it('a camera recognised only by its name is not opened twice', async () => {
    const { nextFreeCamera } = await import('./studioSources');
    const sources = [camera(undefined, stream('Webcam A'))];
    expect(nextFreeCamera(sources, [device('new-id-for-a', 'Webcam A'), device('cam-b', 'Webcam B')])?.deviceId).toBe('cam-b');
  });
  it('the show allows three cameras and refuses a fourth', () => {
    expect(canAddCamera([camera('a'), camera('b')])).toBe(true);
    expect(canAddCamera([camera('a'), camera('b'), camera('c')])).toBe(false);
  });
});
