import { describe, expect, it } from 'vitest';
import { allFeedsDown, cameraRows, cameraState } from './liveCameraManager';

describe('a camera that sends no picture is never called Live', () => {
  it('connected and sending: Live; connected and sending nothing: No picture, with Reconnect offered', () => {
    expect(cameraState({ visible: true, hasVideo: true }, false, false, false)).toBe('live');
    expect(cameraState({ visible: true, hasVideo: true, noPicture: true }, false, false, false)).toBe('no_picture');
    const rows = cameraRows({ sources: [{ id: 'a', kind: 'camera', label: 'Main', visible: true, hasVideo: true, noPicture: true }], devices: [], lostIds: [], recoveringIds: [], paused: false });
    expect(rows[0]).toMatchObject({ state: 'no_picture', stateLabel: 'No picture', canReconnect: true });
  });
  it('the bid rule is unchanged: only lost feeds count as every camera being down', () => {
    expect(allFeedsDown([{ state: 'no_picture' }])).toBe(false);
    expect(allFeedsDown([{ state: 'disconnected' }])).toBe(true);
  });
});
