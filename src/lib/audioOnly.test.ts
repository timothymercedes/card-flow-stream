import { describe, expect, it } from 'vitest';
import { audioPlaylistUrl, playbackHasSound } from './audioOnly';

const MAIN = 'https://customer-abc12345.cloudflarestream.com/0123456789abcdef0123456789abcdef/manifest/video.m3u8';
const playlist = (media: string) => ['#EXTM3U', '#EXT-X-VERSION:6', media, '#EXT-X-STREAM-INF:RESOLUTION=1280x720,AUDIO="group_audio"', 'stream_video.m3u8?x=1'].join('\n');

describe('Audio-Only viewing', () => {
  it('finds the sound-only playlist of a show and keeps its own address details', () => {
    const found = audioPlaylistUrl(playlist('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_audio",NAME="original",DEFAULT=YES,URI="stream_audio.m3u8?lps=1&rcu=2"'), MAIN);
    expect(found).toBe('https://customer-abc12345.cloudflarestream.com/0123456789abcdef0123456789abcdef/manifest/stream_audio.m3u8?lps=1&rcu=2');
  });
  it('answers "none" when the show does not send sound separately, so video viewing is never broken', () => {
    expect(audioPlaylistUrl(playlist('#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",URI="subs.m3u8"'), MAIN)).toBeNull();
    expect(audioPlaylistUrl(playlist('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_audio",NAME="original"'), MAIN)).toBeNull();
    expect(audioPlaylistUrl('', MAIN)).toBeNull();
  });
  it('never follows a sound playlist on another host', () => {
    expect(audioPlaylistUrl(playlist('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="https://elsewhere.example/audio.m3u8"'), MAIN)).toBeNull();
    expect(audioPlaylistUrl(playlist('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="http://customer-abc12345.cloudflarestream.com/a.m3u8"'), MAIN)).toBeNull();
  });
  it('counts sound as playing only when it is loaded and not paused', () => {
    expect(playbackHasSound({ readyState: 4, paused: false })).toBe(true);
    expect(playbackHasSound({ readyState: 4, paused: true })).toBe(false);
    expect(playbackHasSound({ readyState: 1, paused: false })).toBe(false);
  });
});
