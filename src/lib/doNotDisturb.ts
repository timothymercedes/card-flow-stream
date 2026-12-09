// Do Not Disturb (Phase 2, requirement 7). It reuses the quiet-hours window that push, email and text
// delivery already obey, so one switch silences all three the same way: on = an all-day quiet window,
// off = the member's own quiet hours come back. In-app notices keep collecting in the Notification Center.
export type QuietPrefs = { quiet_start: string | null; quiet_end: string | null; event_prefs: Record<string, unknown> | null };
export type QuietPatch = { quiet_start: string | null; quiet_end: string | null; event_prefs: Record<string, unknown> };

export const DND_START = "00:00:00";
export const DND_END = "23:59:59";
const KEY = "_dnd";

type Saved = { start: string | null; end: string | null; since: string };
function saved(p: QuietPrefs): Saved | null {
  const v = p.event_prefs?.[KEY];
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const time = (x: unknown) => (typeof x === "string" && /^\d{2}:\d{2}(:\d{2})?$/.test(x) ? x : null);
  return { start: time(o["start"]), end: time(o["end"]), since: typeof o["since"] === "string" ? o["since"] : "" };
}

/** On only while the all-day window is really in force; a member who edits quiet hours by hand ends it. */
export function dndIsOn(p: QuietPrefs): boolean {
  return saved(p) !== null && String(p.quiet_start ?? "").slice(0, 5) === "00:00" && String(p.quiet_end ?? "").slice(0, 5) === "23:59";
}
export function dndSince(p: QuietPrefs): string | null {
  return dndIsOn(p) ? saved(p)?.since || null : null;
}

/** Turn on: remember the member's own quiet hours, then silence the whole day. Turning on twice keeps the first memory. */
export function dndTurnOn(p: QuietPrefs, nowIso: string): QuietPatch {
  const keep = dndIsOn(p) ? saved(p)! : { start: p.quiet_start, end: p.quiet_end, since: nowIso };
  return { quiet_start: DND_START, quiet_end: DND_END, event_prefs: { ...(p.event_prefs ?? {}), [KEY]: keep } };
}

/** Turn off: put back exactly the quiet hours the member had (none stays none) and forget the memory. */
export function dndTurnOff(p: QuietPrefs): QuietPatch {
  const s = saved(p);
  const rest = { ...(p.event_prefs ?? {}) };
  delete rest[KEY];
  if (!dndIsOn(p)) return { quiet_start: p.quiet_start, quiet_end: p.quiet_end, event_prefs: rest };
  const both = s?.start && s.end ? { quiet_start: s.start, quiet_end: s.end } : { quiet_start: null, quiet_end: null };
  return { ...both, event_prefs: rest };
}
