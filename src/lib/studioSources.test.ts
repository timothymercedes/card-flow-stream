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

describe('adding more cameras (Owner corrections, Dec 20 2026)', () => {
  const live = (label: string, id?: string) => ({ getVideoTracks: () => [{ label, readyState: 'live', getSettings: () => ({ deviceId: id }) }] }) as unknown as MediaStream;
  const cam = (label: string, opts: { deviceId?: string; hardware?: string } = {}) => ({ kind: 'camera' as const, label, stream: live(label, opts.hardware), deviceId: opts.deviceId });
  it('a second camera of the same model is offered: the same name never means the same camera', async () => {
    const { nextFreeCamera } = await import('./studioSources');
    const devices = [device('a', 'HD Webcam'), device('b', 'HD Webcam'), device('c', 'HD Webcam')];
    expect(nextFreeCamera([cam('HD Webcam', { deviceId: 'a', hardware: 'a' })], devices)?.deviceId).toBe('b');
    expect(nextFreeCamera([cam('HD Webcam', { hardware: 'a' }), cam('HD Webcam', { hardware: 'b' })], devices)?.deviceId).toBe('c');
    expect(nextFreeCamera([cam('HD Webcam', { hardware: 'a' }), cam('HD Webcam', { hardware: 'b' }), cam('HD Webcam', { hardware: 'c' })], devices)).toBeNull();
  });
  it('a camera in the show whose identifier is unknown takes one device of its name, not all of them', async () => {
    const { nextFreeCamera } = await import('./studioSources');
    const devices = [device('a', 'HD Webcam'), device('b', 'HD Webcam')];
    expect(nextFreeCamera([cam('HD Webcam')], devices)?.deviceId).toBe('b');
    expect(nextFreeCamera([cam('HD Webcam', { deviceId: 'handoff-key' })], devices)?.deviceId).toBe('b');
    expect(nextFreeCamera([cam('HD Webcam'), cam('HD Webcam')], devices)).toBeNull();
  });
  it('a camera handed over from the pre-live check is recognised by the device it is really using', async () => {
    const { matchesCameraDevice: match } = await import('./studioSources');
    expect(match(cam('HD Webcam', { deviceId: 'handoff-key', hardware: 'a' }), [device('a', 'HD Webcam')], 'a')).toBe(true);
    expect(match(cam('HD Webcam', { deviceId: 'handoff-key', hardware: 'a' }), [device('b', 'HD Webcam')], 'b')).toBe(false);
  });
});

describe('camera windows on the stage', () => {
  it('Fit shows the whole picture: a 4:3 camera in a 16:9 window is outlined at its own shape, centred', async () => {
    const { shownPictureBox } = await import('./studioSources');
    const box = shownPictureBox(1600, 900, 4 / 3, 'contain');
    expect(box.h).toBe(1); expect(box.w).toBeCloseTo(0.75, 5); expect(box.x).toBeCloseTo(0.125, 5);
    const tall = shownPictureBox(400, 900, 16 / 9, 'contain');
    expect(tall.w).toBe(1); expect(tall.h).toBeCloseTo(0.25, 5); expect(tall.y).toBeCloseTo(0.375, 5);
  });
  it('a picture of the same shape as its window, Fill mode and an unknown size use the whole window', async () => {
    const { shownPictureBox } = await import('./studioSources');
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    expect(shownPictureBox(1600, 900, 16 / 9, 'contain').w).toBeCloseTo(1, 5);
    expect(shownPictureBox(1600, 900, 4 / 3, 'cover')).toEqual(whole);
    expect(shownPictureBox(1600, 900, null, 'contain')).toEqual(whole);
  });
  it('a window never leaves the stage', async () => {
    const { keepTileOnStage } = await import('./studioSources');
    expect(keepTileOnStage({ x: 0.9, y: -0.2, w: 0.3, h: 0.3 })).toEqual({ x: 0.7, y: 0, w: 0.3, h: 0.3 });
    expect(keepTileOnStage({ x: 0.5, y: 0.5, w: 2, h: 0.01 })).toEqual({ x: 0, y: 0.5, w: 1, h: 0.1 });
  });
});
