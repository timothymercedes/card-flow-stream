import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import {
  activePresence, applyPresenceChange, applyPresenceList, emptyPresence, PRESENCE_BEAT_MS,
  type PresenceRow, type PresenceState,
} from "@/lib/streamPresence";

export type PresenceUser = PresenceRow;

/**
 * Who is watching a live show.
 * - One place per page reports this viewer as watching (the live room). Pass a null user to only read the list.
 * - The viewer's record is removed only when they really leave the show (or the page), never when the screen
 *   merely re-draws: that removal is what made names vanish and come back.
 * - A read that fails keeps the list already on screen.
 */
export function useStreamPresence(streamId: string | null, userId: string | null, username: string | null, avatarUrl: string | null) {
  const [state, setState] = useState<PresenceState>(emptyPresence);
  const [, setTick] = useState(0);
  const identity = useRef({ username, avatarUrl });
  identity.current = { username, avatarUrl };
  const hasName = !!username;

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  // "Still here" report. Depends only on the show and the account, so a late-loading name or picture never
  // removes and re-adds the viewer.
  useEffect(() => {
    if (!streamId || !userId || !hasName) return;
    let cancelled = false;
    async function beat() {
      const name = identity.current.username;
      if (cancelled || !name) return;
      await supabase.from("live_stream_presence").upsert(
        [{ stream_id: streamId!, user_id: userId!, username: name, avatar_url: identity.current.avatarUrl, last_seen_at: new Date().toISOString() }],
        { onConflict: "stream_id,user_id" },
      );
    }
    void beat();
    const i = setInterval(beat, PRESENCE_BEAT_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void beat(); };
    const leave = () => { void supabase.from("live_stream_presence").delete().eq("stream_id", streamId).eq("user_id", userId).then(() => undefined); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pagehide", leave);
    return () => {
      cancelled = true;
      clearInterval(i);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [streamId, userId, hasName]);
  // A name or picture that changes mid-show is sent with the next report.
  useEffect(() => {
    if (!streamId || !userId || !username) return;
    void supabase.from("live_stream_presence").update({ username, avatar_url: avatarUrl }).eq("stream_id", streamId).eq("user_id", userId).then(() => undefined);
  }, [streamId, userId, username, avatarUrl]);

  // Complete list: on arrival, every 20 seconds, and when the tab comes back. Only the newest successful
  // answer is used; a failed or out-of-date answer changes nothing.
  const version = useRef(0);
  useEffect(() => {
    setState(emptyPresence());
    if (!streamId) return;
    let cancelled = false;
    async function load() {
      const mine = ++version.current;
      const { data, error } = await supabase.from("live_stream_presence").select("user_id, username, avatar_url, last_seen_at").eq("stream_id", streamId!).limit(500);
      if (cancelled || error || !data || mine !== version.current) return;
      setState((s) => applyPresenceList(s, data as PresenceRow[], Date.now()));
    }
    void load();
    const i = setInterval(load, PRESENCE_BEAT_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; clearInterval(i); document.removeEventListener("visibilitychange", onVisible); };
  }, [streamId, userId]);

  // Live updates add or refresh one watcher at a time; they never reload (and so never blank) the whole list.
  useRealtimeChannel(
    { name: `presence-db-${streamId ?? "none"}`, enabled: !!streamId },
    (ch) => ch.on(
      "postgres_changes" as any,
      { event: "*", schema: "public", table: "live_stream_presence", filter: `stream_id=eq.${streamId ?? ""}` },
      (payload: any) => {
        const row = payload?.new as PresenceRow | undefined;
        if (!row || !row.user_id || !row.username) return;
        version.current++;
        setState((s) => applyPresenceChange(s, row, Date.now()));
      },
    ),
  );

  const active = useMemo(() => activePresence(state, Date.now()), [state, Math.floor(Date.now() / 15_000)]);
  return { viewers: active, count: active.length };
}
