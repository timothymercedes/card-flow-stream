/**
 * Browser broadcasts reach Cloudflare Stream over WebRTC (WHIP), and Cloudflare plays those back only over
 * WebRTC (WHEP): the HLS address of such a show answers "not found". Shows sent from OBS (RTMPS) play over HLS.
 * Viewers cannot tell which one a show uses, so the player tries WebRTC first and HLS second.
 */
const STREAM_HOST = /^customer-[a-z0-9]+\.cloudflarestream\.com$/i;

/** WebRTC playback address for a public Cloudflare Stream manifest, or null when the address is not one. */
export function whepUrlFromHls(hlsUrl: string | null | undefined): string | null {
  if (!hlsUrl) return null;
  try {
    const url = new URL(hlsUrl);
    if (url.protocol !== 'https:' || !STREAM_HOST.test(url.hostname) || url.username || url.password) return null;
    const match = url.pathname.match(/^\/([A-Za-z0-9._-]{16,})\/manifest\/video\.m3u8$/);
    if (!match) return null;
    return `https://${url.hostname}/${match[1]}/webRTC/play`;
  } catch { return null; }
}

export type LivePlaybackStatus = 'connecting' | 'live' | 'reconnecting' | 'waiting' | 'offline';
export type LiveSource = 'webrtc' | 'hls';

/** Seconds to wait before trying both sources again: quick at first, then steady so a waiting viewer keeps trying. */
export function liveRetryDelayMs(cycle: number): number {
  return Math.min(1500 + Math.max(0, cycle) * 1500, 8000);
}

/** What the viewer is told. One viewer's own connection problem is never described as the show being down. */
export function livePlaybackStatus(input: { hasFrames: boolean; everPlayed: boolean; cycles: number; online: boolean }): LivePlaybackStatus {
  if (input.hasFrames) return 'live';
  if (!input.online) return 'offline';
  if (input.everPlayed) return 'reconnecting';
  return input.cycles >= 3 ? 'waiting' : 'connecting';
}

/** Collapse the detailed status to the four states the rest of the show page already understands. */
export function legacyPlaybackState(status: LivePlaybackStatus): 'connecting' | 'live' | 'reconnecting' | 'failed' {
  if (status === 'live') return 'live';
  if (status === 'reconnecting') return 'reconnecting';
  if (status === 'offline') return 'failed';
  return 'connecting';
}
