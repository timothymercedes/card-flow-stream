// Viewer playback address for a Cloudflare Stream live input.
// Cloudflare serves playback from the account's own "customer-<code>" address, and that code is NOT the account
// ID. The address therefore always comes from what Cloudflare returned for this input, never from the account ID:
// an address built from the account ID answers "not found" and viewers wait for a picture that never arrives.
const CUSTOMER_HOST = /^customer-[a-z0-9]{8,40}\.cloudflarestream\.com$/i;

function customerHost(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return CUSTOMER_HOST.test(url.hostname) ? url.hostname.toLowerCase() : null;
  } catch { return null; }
}

/** The public HLS address viewers derive WebRTC playback from, or null when Cloudflare did not name its host. */
export function playbackHlsUrl(result: { webRTCPlayback?: { url?: unknown }; webRTC?: { url?: unknown } } | null | undefined, liveInputId: string): string | null {
  if (!/^[a-f0-9]{32}$/i.test(liveInputId)) return null;
  const playback = customerHost(result?.webRTCPlayback?.url);
  const publish = customerHost(result?.webRTC?.url);
  // Both addresses belong to the same account; a disagreement means the response cannot be trusted.
  if (playback && publish && playback !== publish) return null;
  const host = playback ?? publish;
  return host ? `https://${host}/${liveInputId}/manifest/video.m3u8` : null;
}
