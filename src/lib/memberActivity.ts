/** Member activity status: the pure rules shared by the store, the dot and the tests. Nothing here talks to the server. */

export type ActivityState = "live" | "active" | "recent" | "offline" | "none";
export type ActivityVisibility = "everyone" | "followers" | "mutual" | "nobody";

/** A device counts as active for this long after its last recorded activity. Matches the database rule (150 seconds). */
export const ACTIVE_MS = 150_000;
/** After that the member is "recently active" until this long has passed. */
export const RECENT_MS = 15 * 60_000;
/** A visible page stops reporting activity this long after the last tap, key press or scroll. */
export const IDLE_LIMIT_MS = 5 * 60_000;
/** How often an active device reports. The database ignores reports closer together than 45 seconds. */
export const BEAT_EVERY_MS = 60_000;

/** The state of one member from the time of their freshest device report. A null time is "offline", never "hidden". */
export function activityState(beatAt: string | null | undefined, now: number): "active" | "recent" | "offline" {
  if (!beatAt) return "offline";
  const at = Date.parse(beatAt);
  if (!Number.isFinite(at)) return "offline";
  const age = now - at;
  if (age < ACTIVE_MS) return "active";
  if (age < RECENT_MS) return "recent";
  return "offline";
}

/** When the state above next changes by itself, so one timer can wait for it instead of asking the server. */
export function nextActivityChange(beatAt: string | null | undefined, now: number): number | null {
  if (!beatAt) return null;
  const at = Date.parse(beatAt);
  if (!Number.isFinite(at)) return null;
  if (now - at < ACTIVE_MS) return at + ACTIVE_MS;
  if (now - at < RECENT_MS) return at + RECENT_MS;
  return null;
}

/**
 * Whether this device should report activity now. Being signed in is not activity: the page must be on screen and
 * the member must have used it recently, or be watching a live show that is playing.
 */
export function shouldReportActivity(input: { visible: boolean; lastInteractionAt: number; watchingLive: boolean; now: number }): boolean {
  if (!input.visible) return false;
  if (input.watchingLive) return true;
  return input.now - input.lastInteractionAt < IDLE_LIMIT_MS;
}

/** What is drawn. A public live show always wins and never depends on the activity setting. */
export function shownActivity(live: boolean, entry: { beatAt: string | null } | null | undefined, now: number): ActivityState {
  if (live) return "live";
  if (!entry) return "none";
  return activityState(entry.beatAt, now);
}

export const ACTIVITY_LABEL: Record<Exclude<ActivityState, "none">, string> = {
  live: "Live now",
  active: "Active now",
  recent: "Recently active",
  offline: "Offline",
};

export function isActivityVisibility(value: unknown): value is ActivityVisibility {
  return value === "everyone" || value === "followers" || value === "mutual" || value === "nobody";
}

/** A missing database step (the change is not applied yet) as opposed to a real failure. */
export function isMissingActivityStep(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function|does not exist/i.test(error.message ?? "");
}
