/** Rules for the "seller is live" alert sent to followers and show bookmarkers. */
export const LIVE_START_ALERT_EVENT = "live_start_alert";
/** Most live-start alerts one seller may trigger in 24 hours, across all shows. */
export const LIVE_START_ALERT_DAILY_LIMIT = 12;

export type LiveStartAlertSkip = "not-owner" | "not-live" | "private-show" | "daily-limit" | "already-sent";

/** The show must belong to the caller and be genuinely live before anyone is alerted. */
export function liveStartAlertEligibility(input: {
  callerId: string;
  sellerId: string | null | undefined;
  status: string | null | undefined;
  isActive: boolean | null | undefined;
  isPrivate?: boolean | null;
  endedAt: string | null | undefined;
  alertsInLastDay: number;
}): LiveStartAlertSkip | null {
  if (!input.sellerId || input.sellerId !== input.callerId) return "not-owner";
  if (input.isPrivate === true) return "private-show";
  if (input.status !== "live" || input.isActive !== true || input.endedAt) return "not-live";
  if (!Number.isFinite(input.alertsInLastDay) || input.alertsInLastDay >= LIVE_START_ALERT_DAILY_LIMIT) return "daily-limit";
  return null;
}

/** One alert per show: only the earliest recorded claim may send. */
export function ownsLiveStartAlert(myClaimId: string | null | undefined, earliestClaimId: string | null | undefined): boolean {
  return !!myClaimId && myClaimId === earliestClaimId;
}
