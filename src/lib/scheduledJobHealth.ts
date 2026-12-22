/**
 * Scheduled-job health (pure). A job is "late" when no successful run finished within
 * its expected interval plus a grace period; this catches calls that never reached the
 * app (the scheduler's own record cannot tell a slow finish from a lost call).
 */
export type JobHealth = "ok" | "late" | "failing" | "never_ran";

/** Minutes between runs, as scheduled today. Keep in step with the scheduler. */
export const EXPECTED_INTERVAL_MINUTES: Record<string, number> = {
  "bazaar-cj-scan": 1,
  "auction-ending": 5,
  "expire-offers": 5,
  "live-tracking-sync": 5,
  "pickup-safe-exit": 1,
  "show-reminders": 10,
  "shipping-reminders": 60,
  "seller-tier-review": 60,
  "bazaar-shopify-sync": 180,
  "fraud-sweep": 360,
  "financial-reconciliation": 1440,
  "stripe-reconciliation": 1440,
  "daily-buyer-digest": 1440,
  "withdrawal-sender": 15,
  "payout-control-monitor": 360,
};

export function jobHealth(p: { intervalMinutes: number; lastOkAt: string | null; lastRunAt: string | null; lastRunOk: boolean | null; now: number }): JobHealth {
  if (!p.lastRunAt) return "never_ran";
  // Grace: one extra interval, at least 10 minutes, so one lost call is reported but normal jitter is not.
  const graceMs = Math.max(p.intervalMinutes, 10) * 60_000;
  const lastOk = p.lastOkAt ? Date.parse(p.lastOkAt) : NaN;
  if (Number.isFinite(lastOk) && p.now - lastOk <= p.intervalMinutes * 60_000 + graceMs) return "ok";
  return p.lastRunOk === false ? "failing" : "late";
}

/** A short, credential-free summary of a job's answer for the run history. */
export function summarizeJobBody(body: string): string {
  return body.replace(/\s+/g, " ").replace(/(sk|rk|pk|whsec)_[A-Za-z0-9_]{8,}|Bearer\s+\S+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.-]+/g, "[removed]").slice(0, 500);
}
