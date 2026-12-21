// A tiny "something changed, read it again" signal shared by everyone in a live room. The database does not send
// buyers live updates about the show's team or removals, so the host's or moderator's device rings this instead.
// A ring carries no information anyone acts on: every device re-reads the real records, so a false ring is harmless.
import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type DoorbellKind = "team" | "removal" | "photo";
type Listener = (kind: DoorbellKind) => void;
const rooms = new Map<string, { channel: RealtimeChannel; listeners: Set<Listener>; ready: boolean }>();
const KINDS: readonly string[] = ["team", "removal", "photo"];

export function ringLiveDoorbell(streamId: string, kind: DoorbellKind) {
  const room = rooms.get(streamId);
  if (!room) return;
  room.listeners.forEach((l) => { try { l(kind); } catch { /* a listener must not stop the others */ } });
  if (room.ready) void room.channel.send({ type: "broadcast", event: "ring", payload: { kind } });
}

export function useLiveDoorbell(streamId: string | null | undefined, onRing: Listener) {
  const handler = useRef(onRing);
  handler.current = onRing;
  useEffect(() => {
    if (!streamId) return;
    const listener: Listener = (kind) => handler.current(kind);
    let room = rooms.get(streamId);
    if (!room) {
      const created = { channel: supabase.channel(`live-doorbell-${streamId}`, { config: { broadcast: { self: false } } }), listeners: new Set<Listener>(), ready: false };
      created.channel.on("broadcast", { event: "ring" }, (msg: { payload?: { kind?: unknown } }) => {
        const kind = msg.payload?.kind;
        if (typeof kind === "string" && KINDS.includes(kind)) created.listeners.forEach((l) => l(kind as DoorbellKind));
      }).subscribe((status) => { created.ready = status === "SUBSCRIBED"; });
      rooms.set(streamId, created);
      room = created;
    }
    room.listeners.add(listener);
    const mine = room;
    return () => {
      mine.listeners.delete(listener);
      if (mine.listeners.size === 0) { rooms.delete(streamId); void supabase.removeChannel(mine.channel); }
    };
  }, [streamId]);
}
