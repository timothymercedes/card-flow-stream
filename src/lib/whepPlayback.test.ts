import { describe, expect, it } from 'vitest';
import { legacyPlaybackState, livePlaybackStatus, liveRetryDelayMs, whepUrlFromHls } from './whepPlayback';

describe('live playback source', () => {
  it('derives the WebRTC playback address from the public manifest', () => {
    expect(whepUrlFromHls('https://customer-1eee135cba4499f0dc5dbc8d91f4d2cf.cloudflarestream.com/690d92fcf7612bb941021d2cbfe9b2cf/manifest/video.m3u8'))
      .toBe('https://customer-1eee135cba4499f0dc5dbc8d91f4d2cf.cloudflarestream.com/690d92fcf7612bb941021d2cbfe9b2cf/webRTC/play');
  });
  it('refuses addresses that are not a Cloudflare Stream manifest', () => {
    for (const bad of [null, '', 'http://customer-a.cloudflarestream.com/690d92fcf7612bb941021d2cbfe9b2cf/manifest/video.m3u8', 'https://evil.example/690d92fcf7612bb941021d2cbfe9b2cf/manifest/video.m3u8', 'https://customer-a.cloudflarestream.com/x/manifest/video.m3u8', '/api/private-flex-playback?grant=1'])
      expect(whepUrlFromHls(bad)).toBeNull();
  });
  it('keeps trying at a steady pace', () => {
    expect(liveRetryDelayMs(0)).toBe(1500);
    expect(liveRetryDelayMs(50)).toBe(8000);
  });
  it('tells a viewer the truth about their own connection', () => {
    expect(livePlaybackStatus({ hasFrames: true, everPlayed: true, cycles: 9, online: false })).toBe('live');
    expect(livePlaybackStatus({ hasFrames: false, everPlayed: false, cycles: 0, online: true })).toBe('connecting');
    expect(livePlaybackStatus({ hasFrames: false, everPlayed: false, cycles: 3, online: true })).toBe('waiting');
    expect(livePlaybackStatus({ hasFrames: false, everPlayed: true, cycles: 1, online: true })).toBe('reconnecting');
    expect(livePlaybackStatus({ hasFrames: false, everPlayed: true, cycles: 1, online: false })).toBe('offline');
    expect(legacyPlaybackState('waiting')).toBe('connecting');
    expect(legacyPlaybackState('offline')).toBe('failed');
  });
});
