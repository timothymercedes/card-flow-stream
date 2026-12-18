import { supabase } from "@/integrations/supabase/client";
import { isMissingActivityStep, nextActivityChange, shownActivity, type ActivityState } from "@/lib/memberActivity";

/**
 * One shared activity store for the whole app. Every profile picture registers the member it shows; the store asks
 * the database once for all of them together, then listens to each permitted member's private live-update channel
 * (the database decides who may listen). Colours change over time from a local timer, never by asking again.
 * Before the database change is applied it falls back to the earlier Messages-only request, and otherwise shows nothing.
 */
type Entry = { beatAt: string | null; seenAt: string | null; topic: string | null };
type Channel = ReturnType<typeof supabase.channel>;
type Mode = "unknown" | "full" | "legacy";

const MAX_CHANNELS = 60;
const SAFETY_REFRESH_MS = 180_000;
const LEGACY_REFRESH_MS = 60_000;

let viewer: string | null = null;
let mode: Mode = "unknown";
let liveAvailable = true;
const watchers = new Map<string, number>();
const entries = new Map<string, Entry | null>();
const liveShows = new Map<string, string>();
const shown = new Map<string, ActivityState>();
const channels = new Map<string, { topic: string; channel: Channel }>();
const listeners = new Set<() => void>();
const queue = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let changeTimer: ReturnType<typeof setTimeout> | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
let liveChannel: Channel | null = null;
let lastRefresh = 0;
let generation = 0;

function emit() { for (const l of listeners) l(); }

/** Recomputes what each watched member shows, tells React only when something changed, and schedules the next change. */
function recompute() {
  const now = Date.now();
  let changed = false;
  let next: number | null = null;
  for (const id of watchers.keys()) {
    const entry = entries.get(id);
    const state = shownActivity(liveShows.has(id), entry, now);
    if (shown.get(id) !== state) { shown.set(id, state); changed = true; }
    const at = entry ? nextActivityChange(entry.beatAt, now) : null;
    if (at !== null && (next === null || at < next)) next = at;
  }
  if (changeTimer) { clearTimeout(changeTimer); changeTimer = null; }
  if (next !== null) changeTimer = setTimeout(recompute, Math.max(1_000, next - now + 250));
  if (changed) emit();
}

function dropChannel(id: string) {
  const held = channels.get(id);
  if (!held) return;
  channels.delete(id);
  void supabase.removeChannel(held.channel);
}

function listen(id: string, topic: string | null) {
  const held = channels.get(id);
  if (held && held.topic === topic) return;
  dropChannel(id);
  if (!topic || !watchers.has(id) || channels.size >= MAX_CHANNELS) return;
  let joined = false;
  const channel = supabase.channel(topic, { config: { private: true } })
    .on("broadcast", { event: "beat" }, ({ payload }) => {
      const entry = entries.get(id);
      const at = typeof payload?.["at"] === "string" ? payload["at"] as string : new Date().toISOString();
      if (entry) { entries.set(id, { ...entry, beatAt: at, seenAt: at }); recompute(); }
    })
    .on("broadcast", { event: "out" }, () => {
      const entry = entries.get(id);
      if (entry) { entries.set(id, { ...entry, beatAt: null }); recompute(); }
    })
    .on("broadcast", { event: "refresh" }, () => { request(id); })
    .subscribe((status) => {
      // A reconnect may have missed a change; a first join was loaded a moment ago.
      if (status === "SUBSCRIBED") { if (joined) request(id); joined = true; }
    });
  channels.set(id, { topic, channel });
}

function request(id: string) {
  queue.add(id);
  if (!flushTimer) flushTimer = setTimeout(flush, 40);
}

async function loadLive(ids: string[], gen: number) {
  if (!liveAvailable || ids.length === 0) return;
  const { data, error } = await (supabase.rpc as any)("member_live_now", { _ids: ids });
  if (gen !== generation) return;
  if (error) { if (isMissingActivityStep(error)) liveAvailable = false; return; }
  for (const id of ids) liveShows.delete(id);
  for (const row of (data ?? []) as { host_id: string; show_id: string }[]) liveShows.set(row.host_id, row.show_id);
}

async function loadActivity(ids: string[], gen: number) {
  if (!viewer || ids.length === 0) return;
  if (mode !== "legacy") {
    const { data, error } = await (supabase.rpc as any)("member_activity", { _ids: ids });
    if (gen !== generation) return;
    if (!error) {
      mode = "full";
      const rows = new Map(((data ?? []) as { member_id: string; beat_at: string | null; seen_at: string | null; topic: string | null }[]).map((r) => [r.member_id, r]));
      for (const id of ids) {
        const row = rows.get(id);
        // No row means the database hides this member from the viewer: no indicator at all.
        entries.set(id, row ? { beatAt: row.beat_at, seenAt: row.seen_at ?? row.beat_at, topic: row.topic } : null);
        listen(id, row?.topic ?? null);
      }
      return;
    }
    if (!isMissingActivityStep(error)) return;
    mode = "legacy";
  }
  // Earlier rule, kept until the database change is applied: only people the viewer already talks to.
  const { data, error } = await (supabase.rpc as any)("dm_presence", { _ids: ids.slice(0, 100) });
  if (gen !== generation || error) return;
  const rows = new Map(((data ?? []) as { user_id: string; online: boolean; last_active_at: string | null }[]).map((r) => [r.user_id, r]));
  for (const id of ids) {
    const row = rows.get(id);
    entries.set(id, row ? { beatAt: row.online ? row.last_active_at : null, seenAt: row.last_active_at, topic: null } : null);
  }
}

async function flush() {
  flushTimer = null;
  const ids = [...queue].filter((id) => watchers.has(id));
  queue.clear();
  if (ids.length === 0) return;
  const gen = generation;
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    await Promise.all([loadActivity(part, gen), loadLive(part, gen)]).catch(() => undefined);
    if (gen !== generation) return;
  }
  lastRefresh = Date.now();
  recompute();
}

function refreshAll() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  for (const id of watchers.keys()) queue.add(id);
  if (queue.size && !flushTimer) flushTimer = setTimeout(flush, 40);
}

function onVisible() {
  if (document.visibilityState === "visible" && Date.now() - lastRefresh > 60_000) refreshAll();
  recompute();
}

function start() {
  if (refreshTimer || typeof window === "undefined") return;
  refreshTimer = setInterval(() => { if (Date.now() - lastRefresh >= (mode === "legacy" ? LEGACY_REFRESH_MS : SAFETY_REFRESH_MS) - 1_000) refreshAll(); }, LEGACY_REFRESH_MS);
  document.addEventListener("visibilitychange", onVisible);
  // One shared, data-light channel: a public show started or ended somewhere.
  liveChannel = supabase.channel("live-now")
    .on("broadcast", { event: "changed" }, ({ payload }) => {
      const host = typeof payload?.["host"] === "string" ? payload["host"] as string : null;
      if (host && watchers.has(host)) request(host);
    })
    .subscribe();
}

function stop() {
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
  if (changeTimer) { clearTimeout(changeTimer); changeTimer = null; }
  if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
  if (liveChannel) { void supabase.removeChannel(liveChannel); liveChannel = null; }
  for (const id of [...channels.keys()]) dropChannel(id);
}

/** Registers one drawn profile picture. Returns the function that unregisters it. */
export function watchMemberActivity(id: string): () => void {
  watchers.set(id, (watchers.get(id) ?? 0) + 1);
  if (watchers.size === 1 && watchers.get(id) === 1) start();
  if (!entries.has(id) && !liveShows.has(id)) request(id);
  else { const held = entries.get(id); if (held?.topic) listen(id, held.topic); recompute(); }
  return () => {
    const left = (watchers.get(id) ?? 1) - 1;
    if (left > 0) { watchers.set(id, left); return; }
    watchers.delete(id);
    shown.delete(id);
    // Pages redraw the same people constantly; keep the channel briefly so a page change does not rejoin it.
    setTimeout(() => { if (!watchers.has(id)) dropChannel(id); if (watchers.size === 0) stop(); }, 20_000);
  };
}

export function subscribeMemberActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function memberActivityState(id: string | null | undefined): ActivityState {
  return id ? shown.get(id) ?? "none" : "none";
}

export function memberLiveShow(id: string | null | undefined): string | null {
  return id ? liveShows.get(id) ?? null : null;
}

export function memberLastSeen(id: string | null | undefined): string | null {
  return id ? entries.get(id)?.seenAt ?? null : null;
}

/** Ask again for one member now, for example right after following them or changing your own setting. */
export function refreshMemberActivity(id?: string | null) {
  if (id) { if (watchers.has(id)) request(id); } else refreshAll();
}

/** A change of signed-in member forgets everything: one member's permitted view must never reach another. */
export function setActivityViewer(next: string | null) {
  if (viewer === next) return;
  viewer = next;
  generation += 1;
  mode = "unknown";
  entries.clear(); liveShows.clear(); queue.clear();
  for (const id of [...channels.keys()]) dropChannel(id);
  for (const id of watchers.keys()) queue.add(id);
  recompute();
  if (queue.size && !flushTimer) flushTimer = setTimeout(flush, 40);
}
