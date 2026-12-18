import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { recentRead } from "@/lib/recentRead";
import { BEAT_EVERY_MS, shouldReportActivity } from "@/lib/memberActivity";
import { liveSession, liveVideoElement } from "@/lib/liveSession";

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

/** Whether a live show is really playing on this page (the show page or the floating player). */
function watchingLive(): boolean {
  const video = liveVideoElement.current;
  return !!liveSession.get().session && !!video && !video.paused && !video.ended && video.readyState > 2;
}

/**
 * Reports that the signed-in member is active on this device, about once a minute, and only while the page is on
 * screen and in use (or a live show is playing on it). Staying signed in is not activity: an untouched page stops
 * reporting after five minutes, and the first tap afterwards reports again at once.
 */
export function usePresenceHeartbeat(userId: string | undefined) {
  useEffect(() => {
    if (!userId || typeof document === "undefined") return;
    let stopped = false;
    let lastInteractionAt = Date.now();
    let lastBeatAt = 0;
    const beat = () => {
      const now = Date.now();
      if (stopped || !shouldReportActivity({ visible: document.visibilityState === "visible", lastInteractionAt, watchingLive: watchingLive(), now })) return;
      lastBeatAt = now;
      void recentRead(`presence-beat:${userId}`, 50_000, () => (supabase.rpc as any)("touch_presence") as PromiseLike<{ error: unknown }>).then(({ error }: any) => { if (error) stopped = true; });
    };
    const used = () => {
      const idle = Date.now() - lastBeatAt > BEAT_EVERY_MS;
      lastInteractionAt = Date.now();
      if (idle) beat(); // coming back after a pause shows at once
    };
    beat();
    const t = setInterval(beat, BEAT_EVERY_MS);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, used, { passive: true, capture: true });
    document.addEventListener("visibilitychange", used);
    return () => {
      clearInterval(t);
      for (const e of events) window.removeEventListener(e, used, { capture: true });
      document.removeEventListener("visibilitychange", used);
    };
  }, [userId]);
}
