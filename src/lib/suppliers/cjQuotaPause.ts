/**
 * CJ gives a fixed number of request points per day. Once they are used up every call fails
 * until CJ's daily reset, so a scan slice would spend its whole time budget achieving nothing.
 * After such an error the scan waits this long before trying again (pure helper).
 */
export const CJ_QUOTA_PAUSE_MINUTES = 15;

/** True for CJ's "daily request allowance is used up" answer, however it is prefixed. */
export function isCjQuotaError(message: string | null | undefined): boolean {
  return !!message && /insufficient api points/i.test(message);
}

export function cjQuotaPausedUntil(p: { lastError: string | null | undefined; lastRunAt: string | null | undefined; now: number }): number | null {
  if (!isCjQuotaError(p.lastError) || !p.lastRunAt) return null;
  const last = Date.parse(p.lastRunAt);
  // A run time that cannot be read, or lies in the future, never pauses the scan (no endless pause).
  if (!Number.isFinite(last) || last > p.now + 60_000) return null;
  const until = last + CJ_QUOTA_PAUSE_MINUTES * 60_000;
  return p.now < until ? until : null;
}

/**
 * True when CJ did not answer the question at all: allowance used up, rate limit, network fault or a CJ
 * outage. Such a refusal says nothing about the product, so it must never reject an option, hide a
 * product, skip a product in the catalog walk or use up a retry.
 */
export function isCjRefusedCall(e: unknown): boolean {
  const x = e as { message?: string; retryable?: boolean; code?: string } | null;
  return isCjQuotaError(x?.message) || x?.retryable === true || x?.code === "rate_limited";
}

/** True when CJ gave a definite answer that the product no longer exists there (a real outcome, not a refusal). */
export function isCjProductGone(e: unknown): boolean {
  const x = e as { message?: string; code?: string } | null;
  return !isCjRefusedCall(e) && (x?.code === "not_found" || /removed from shelves|product not found/i.test(x?.message ?? ""));
}
