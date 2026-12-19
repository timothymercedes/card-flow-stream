/**
 * Saved viewer figures for one broadcast, read from the database step broadcast_viewer_stats.
 * A broadcast that started before recording began, a refused read or a malformed answer all give
 * "not recorded" (null), never zero. Only signed-in members are counted.
 */
export type BroadcastStats = { viewers: number | null; peakViewers: number | null; guests: number | null };
export const BROADCAST_STATS_UNRECORDED: BroadcastStats = { viewers: null, peakViewers: null, guests: null };
const whole = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
export function parseBroadcastStats(raw: unknown, failed = false): BroadcastStats {
  if (failed || !raw || typeof raw !== 'object' || Array.isArray(raw)) return BROADCAST_STATS_UNRECORDED;
  const r = raw as Record<string, unknown>;
  if (r['recorded'] !== true) return BROADCAST_STATS_UNRECORDED;
  const viewers = whole(r['unique_viewers']), peak = whole(r['peak_viewers']);
  // The highest number at one moment can never exceed the number of different viewers; an answer that says so is not trusted.
  if (viewers == null || peak == null || peak > viewers) return { ...BROADCAST_STATS_UNRECORDED, guests: whole(r['guests']) };
  return { viewers, peakViewers: peak, guests: whole(r['guests']) };
}
