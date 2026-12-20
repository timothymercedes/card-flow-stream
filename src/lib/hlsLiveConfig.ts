import type { HlsConfig } from "hls.js";

/** Player settings for a live show. `weak` is a slow or data-saving connection, where stability comes before low delay. */
export function hlsLiveConfig(weak: boolean): Partial<HlsConfig> {
  return {
    enableWorker: true,
    lowLatencyMode: !weak,
    backBufferLength: 30, // smoother recovery without ballooning memory
    maxBufferLength: weak ? 20 : 12,
    maxMaxBufferLength: weak ? 60 : 30,
    // A viewer who buffered once must not stay behind for the rest of the show: playback speeds up slightly
    // (not audibly) until it is back at the normal distance from the host, and jumps forward when far behind.
    maxLiveSyncPlaybackRate: weak ? 1 : 1.08,
    liveSyncDurationCount: 3, // the player refuses a maximum without its matching normal distance
    liveMaxLatencyDurationCount: weak ? 12 : 8,
    capLevelToPlayerSize: true,
    capLevelOnFPSDrop: true,
    // Tolerate brief network blips
    manifestLoadingMaxRetry: 6,
    manifestLoadingRetryDelay: 500,
    levelLoadingMaxRetry: 6,
    fragLoadingMaxRetry: 6,
  };
}
