// "X joined the live" / "X left the live" notices for the public chat. They are worked out on each viewer's own
// screen from who is present; nothing is written to the chat history and no member's account posts them.
// Pure: the page feeds it the present members and the clock.

export type Member = { key: string; name: string; quiet?: boolean };
export type ActivityNotice = { id: string; kind: "join" | "leave"; text: string; at: number; names: string[] };
export type ActivityState = {
  ready: boolean;
  present: Map<string, string>;
  /** People who dropped off and may simply be reconnecting: announced as left only after the grace time. */
  leaving: Map<string, { name: string; at: number }>;
  joins: string[];
  leaves: string[];
  lastEmit: number;
  seq: number;
};

/** A refresh, a rotation or a brief signal loss comes back well inside this, so it is never announced. */
export const LEAVE_GRACE_MS = 25_000;
/** At most one join line and one leave line per window, however busy the show is. */
export const NOTICE_WINDOW_MS = 6_000;
export const HIDE_ACTIVITY_KEY = "pb:live:hide-activity";

export const newActivityState = (): ActivityState => ({ ready: false, present: new Map(), leaving: new Map(), joins: [], leaves: [], lastEmit: 0, seq: 0 });

const cleanName = (v: unknown) => String(v ?? "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 24);
/** Guests, nameless entries and members who asked not to be announced never produce a notice. */
export function announceable(m: Member, selfKey: string, excluded?: ReadonlySet<string>): boolean {
  const name = cleanName(m.name);
  return m.key !== selfKey && !m.key.startsWith("guest-") && !m.quiet && name.length > 0 && name !== "viewer" && !excluded?.has(m.key);
}

/** One line for any number of people: "A joined the live.", "A and B …", "A, B and 3 others …". */
export function activityText(kind: "join" | "leave", names: readonly string[]): string {
  const verb = kind === "join" ? "joined the live." : "left the live.";
  const list = [...new Set(names)];
  if (list.length === 0) return "";
  if (list.length === 1) return `${list[0]} ${verb}`;
  if (list.length === 2) return `${list[0]} and ${list[1]} ${verb}`;
  const rest = list.length - 2;
  return `${list[0]}, ${list[1]} and ${rest} ${rest === 1 ? "other" : "others"} ${verb}`;
}

/**
 * Takes the people present now and returns the notices to show. One presence entry per account, so a second
 * device or tab of the same member changes nothing. The first roster is who was already here: no notices.
 */
export function stepActivity(prev: ActivityState, roster: readonly Member[], now: number, selfKey: string, excluded?: ReadonlySet<string>): { state: ActivityState; notices: ActivityNotice[] } {
  const state: ActivityState = { ...prev, present: new Map(prev.present), leaving: new Map(prev.leaving), joins: [...prev.joins], leaves: [...prev.leaves] };
  const current = new Map<string, string>();
  for (const key of excluded ?? []) {
    const name = state.present.get(key) ?? state.leaving.get(key)?.name;
    state.present.delete(key);
    state.leaving.delete(key);
    if (name) { state.joins = state.joins.filter((n) => n !== name); state.leaves = state.leaves.filter((n) => n !== name); }
  }
  // A privacy change or lost name is not a departure; suppress pending notices for that account.
  for (const m of roster) {
    if (announceable(m, selfKey, excluded)) continue;
    const name = state.present.get(m.key) ?? state.leaving.get(m.key)?.name;
    state.present.delete(m.key);
    state.leaving.delete(m.key);
    if (name) { state.joins = state.joins.filter((n) => n !== name); state.leaves = state.leaves.filter((n) => n !== name); }
  }
  for (const m of roster) if (announceable(m, selfKey, excluded)) current.set(m.key, cleanName(m.name));
  if (!state.ready) { state.ready = true; state.present = current; state.lastEmit = now; return { state, notices: [] }; }
  for (const [key, name] of current) {
    const oldName = state.present.get(key) ?? state.leaving.get(key)?.name;
    if (oldName && oldName !== name) {
      // Consent can change during the batching window: never emit the earlier, now-private name.
      state.joins = state.joins.map((pending) => pending === oldName ? name : pending);
    }
    if (state.present.has(key)) continue;
    if (state.leaving.delete(key)) continue; // back within the grace time: neither a leave nor a join
    state.joins.push(name);
  }
  for (const [key, name] of state.present) if (!current.has(key)) state.leaving.set(key, { name, at: now });
  for (const [key, gone] of state.leaving) {
    if (now - gone.at < LEAVE_GRACE_MS) continue;
    state.leaving.delete(key);
    const joined = state.joins.indexOf(gone.name);
    if (joined >= 0) state.joins.splice(joined, 1); // came and went inside one window: say nothing
    else state.leaves.push(gone.name);
  }
  state.present = current;
  const notices: ActivityNotice[] = [];
  if (now - state.lastEmit >= NOTICE_WINDOW_MS && (state.joins.length > 0 || state.leaves.length > 0)) {
    for (const kind of ["join", "leave"] as const) {
      const names = kind === "join" ? state.joins : state.leaves;
      if (names.length === 0) continue;
      notices.push({ id: `activity-${kind}-${now}-${++state.seq}`, kind, text: activityText(kind, names), at: now, names: [...new Set(names)] });
    }
    state.joins = []; state.leaves = []; state.lastEmit = now;
  }
  return { state, notices };
}
