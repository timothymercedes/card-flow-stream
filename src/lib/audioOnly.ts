/**
 * Audio-Only viewing (Owner-approved Dec 20 2026): a viewer on a weak connection may listen to a show without
 * loading its picture, and may switch back to video at any time. It changes only what this one viewer receives:
 * the broadcast, other viewers, bids, chat and the auction are untouched.
 */

/**
 * The sound-only playlist of an HLS show, read from its main playlist, or null when the show does not send sound
 * separately. Only an address on the same host as the show is accepted.
 */
export function audioPlaylistUrl(mainPlaylist: string, mainUrl: string): string | null {
  const line = mainPlaylist.split(/\r?\n/).find((l) => l.startsWith('#EXT-X-MEDIA:') && /(?:^|[:,])TYPE=AUDIO(?:,|$)/.test(l));
  const uri = line?.match(/(?:^|[:,])URI="([^"]+)"/)?.[1];
  if (!uri) return null;
  try {
    const base = new URL(mainUrl, typeof window === 'undefined' ? 'https://invalid.invalid' : window.location.href);
    const url = new URL(uri, base);
    if (url.protocol !== base.protocol || url.host !== base.host || url.username || url.password) return null;
    return url.toString();
  } catch { return null; }
}

/** Sound is really playing. Used instead of "frames on screen" while no picture is loaded. */
export function playbackHasSound(media: Pick<HTMLMediaElement, 'readyState' | 'paused'>): boolean {
  return media.readyState >= 2 && !media.paused;
}

/** How Audio-Only is being delivered: sound alone, or (when a show cannot send sound alone) the smallest picture, hidden. */
export type AudioOnlyDelivery = 'sound' | 'smallest-picture';
