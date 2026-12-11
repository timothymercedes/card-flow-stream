import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { recentRead } from "@/lib/recentRead";

export type ConversationSignal = "idle" | "typing" | "recording";

/** Typing and voice-recording indicators for one private conversation. Nothing is stored; signals fade after a few seconds. */
export function useConversationSignals(meId: string | undefined, otherId: string | undefined, enabled = true) {
  const [signal, setSignal] = useState<ConversationSignal>("idle");
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastSent = useRef<{ state: ConversationSignal; at: number }>({ state: "idle", at: 0 });
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!meId || !otherId || !enabled) return;
    const ch = supabase.channel(`dm-signal:${[meId, otherId].sort().join(":")}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "signal" }, ({ payload }) => {
      if (payload?.from !== otherId) return;
      const next: ConversationSignal = payload.state === "typing" || payload.state === "recording" ? payload.state : "idle";
      setSignal(next);
      if (fade.current) clearTimeout(fade.current);
      if (next !== "idle") fade.current = setTimeout(() => setSignal("idle"), 6000);
    }).subscribe();
    channel.current = ch;
    return () => { if (fade.current) clearTimeout(fade.current); channel.current = null; setSignal("idle"); void supabase.removeChannel(ch); };
  }, [meId, otherId, enabled]);

  const send = useCallback((state: ConversationSignal) => {
    const now = Date.now();
    if (state === lastSent.current.state && state !== "idle" && now - lastSent.current.at < 2500) return;
    if (state === "idle" && lastSent.current.state === "idle") return;
    lastSent.current = { state, at: now };
    void channel.current?.send({ type: "broadcast", event: "signal", payload: { from: meId, state } });
  }, [meId]);

  return { signal, send };
}

export type PresenceInfo = { online: boolean; last_active_at: string | null };

/** Online / last-active for people the caller already talks to. The database hides anyone who turned status off or is blocked. */
export function usePresence(ids: string[]) {
  const [map, setMap] = useState<Record<string, PresenceInfo>>({});
  const key = [...ids].sort().join(",");
  useEffect(() => {
    if (!key) { setMap({}); return; }
    let cancelled = false;
    const load = async () => {
      const { data, error } = await (supabase.rpc as any)("dm_presence", { _ids: key.split(",") });
      if (cancelled || error) return;
      setMap(Object.fromEntries((data ?? []).map((r: any) => [r.user_id, { online: !!r.online, last_active_at: r.last_active_at }])));
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [key]);
  return map;
}

/** Records that the signed-in member is active, at most every two minutes while the tab is visible. */
export function usePresenceHeartbeat(userId: string | undefined) {
  useEffect(() => {
    if (!userId || typeof document === "undefined") return;
    let stopped = false;
    // Every page starts this heartbeat again; one beat a minute per member is enough to show them as active.
    const beat = () => { if (!stopped && document.visibilityState === "visible") void recentRead(`presence-beat:${userId}`, 60_000, () => (supabase.rpc as any)("touch_presence") as PromiseLike<{ error: unknown }>).then(({ error }: any) => { if (error) stopped = true; }); };
    beat();
    const t = setInterval(beat, 120_000);
    document.addEventListener("visibilitychange", beat);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", beat); };
  }, [userId]);
}
