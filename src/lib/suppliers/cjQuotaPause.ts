/**
 * CJ gives a fixed number of request points per day. Once they are used up every call fails
 * until CJ's daily reset, so a scan slice would spend its whole time budget achieving nothing.
 * After such an error the scan waits this long before trying again (pure helper).
 */
export const CJ_QUOTA_PAUSE_MINUTES = 15;

export function cjQuotaPausedUntil(p: { lastError: string | null | undefined; lastRunAt: string | null | undefined; now: number }): number | null {
  if (!p.lastError || !/insufficient api points/i.test(p.lastError) || !p.lastRunAt) return null;
  const last = Date.parse(p.lastRunAt);
  if (!Number.isFinite(last)) return null;
  const until = last + CJ_QUOTA_PAUSE_MINUTES * 60_000;
  return p.now < until ? until : null;
}
