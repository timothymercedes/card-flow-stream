// Who is watching a show right now. Kept apart from the screen so the rules can be tested:
// a failed read never empties the list, and a watcher is judged by when THIS device last heard from them,
// never by comparing another device's clock with ours (that made names vanish and come back).
export type PresenceRow = { user_id: string; username: string; avatar_url: string | null; last_seen_at: string };

/** How often each watcher says "still here". */
export const PRESENCE_BEAT_MS = 20_000;
/** A background tab may only report once a minute, so a watcher is kept for two and a half minutes of silence. */
export const PRESENCE_IDLE_MS = 150_000;
/** A record first seen with a stamp this old is a leftover from an earlier visit, not a watcher. */
export const PRESENCE_LEFTOVER_MS = 10 * 60_000;

export type PresenceState = { rows: ReadonlyMap<string, PresenceRow>; heard: ReadonlyMap<string, number> };

export function emptyPresence(): PresenceState {
  return { rows: new Map(), heard: new Map() };
}

function heardAt(state: PresenceState, row: PresenceRow, now: number): number {
  const before = state.rows.get(row.user_id);
  const known = state.heard.get(row.user_id);
  if (before && known !== undefined && before.last_seen_at === row.last_seen_at) return known;
  if (!before) {
    const stamp = new Date(row.last_seen_at).getTime();
    if (Number.isFinite(stamp) && now - stamp > PRESENCE_LEFTOVER_MS) return now - PRESENCE_IDLE_MS;
  }
  return now;
}

/** A complete, successful read of the show's watchers: people no longer in it have left. */
export function applyPresenceList(state: PresenceState, list: readonly PresenceRow[], now: number): PresenceState {
  const rows = new Map<string, PresenceRow>();
  const heard = new Map<string, number>();
  for (const row of list) {
    if (!row || !row.user_id) continue;
    heard.set(row.user_id, heardAt(state, row, now));
    rows.set(row.user_id, row);
  }
  return { rows, heard };
}

/** One live update about one watcher (joined or still here). */
export function applyPresenceChange(state: PresenceState, row: PresenceRow, now: number): PresenceState {
  if (!row || !row.user_id) return state;
  const rows = new Map(state.rows);
  const heard = new Map(state.heard);
  heard.set(row.user_id, heardAt(state, row, now));
  rows.set(row.user_id, row);
  return { rows, heard };
}

export function removePresence(state: PresenceState, userId: string): PresenceState {
  if (!state.rows.has(userId)) return state;
  const rows = new Map(state.rows);
  const heard = new Map(state.heard);
  rows.delete(userId); heard.delete(userId);
  return { rows, heard };
}

/** Watchers heard from recently, in a steady order so the list never reshuffles. */
export function activePresence(state: PresenceState, now: number): PresenceRow[] {
  const out: PresenceRow[] = [];
  for (const [id, row] of state.rows) {
    const at = state.heard.get(id);
    if (at !== undefined && now - at < PRESENCE_IDLE_MS) out.push(row);
  }
  return out.sort((a, b) => a.username.localeCompare(b.username) || a.user_id.localeCompare(b.user_id));
}
